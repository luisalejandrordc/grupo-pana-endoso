package main

import (
	"endosoflow/internal/auth"
	"endosoflow/internal/customers"
	"strings"
	"time"

	"github.com/google/uuid"
)

// The invented cast. Everything here is fake: document numbers use ranges real people do not have in these
// fields (9xxxxxxx DNIs, 206010xxxxx RUCs, 9-prefixed CE/PAS/CDI), and every address ends in a domain that is
// only used by this script, so a seeded database can never email or collide with a real person.
const (
	employeeDomain = "seed.grupopana.pe"
	customerDomain = "seed.example.org"
)

// memberSpec is one employee and the way they work. speed multiplies how long they take (below 1 is fast), and
// cancelBias how likely their sales are to be cancelled; together they make the Advisors tab worth reading.
type memberSpec struct {
	role        auth.Role
	first, last string
	gender      string
	doc         string
	// joinOffset is when the account is created, in days from the start of the history (negative = before it).
	// joinFrac, when set, is a fraction of the history instead (a late hire).
	joinOffset float64
	joinFrac   float64
	// leaveFrac, when set, is the fraction of the history after which the employee has left the company.
	leaveFrac  float64
	speed      float64
	cancelBias float64
	weight     float64 // share of the sales an advisor receives
	photo      bool
	// real is set for people typed by hand in the staff file; they keep exactly the data typed there.
	real     *realPerson
	hireDate time.Time
}

var teamSpecs = []memberSpec{
	{role: auth.RoleSystemAdmin, first: "Carla", last: "Mendoza Rivas", gender: "F", doc: "40123001", joinOffset: -10, photo: true},
	{role: auth.RoleSystemAdmin, first: "Ricardo", last: "Montoya Beltrán", gender: "M", doc: "40123009", joinOffset: -9, photo: true},
	{role: auth.RoleSalesManager, first: "Jorge", last: "Salas Prieto", gender: "M", doc: "40123002", joinOffset: -8, photo: true},
	{role: auth.RoleSalesAdvisor, first: "Diego", last: "Ramírez Soto", gender: "M", doc: "40123003", joinOffset: -6, speed: 0.85, cancelBias: 0.8, weight: 1.2, photo: true},
	{role: auth.RoleSalesAdvisor, first: "María Fernanda", last: "Torres Salazar", gender: "F", doc: "40123004", joinOffset: -6, speed: 1.0, cancelBias: 1.0, weight: 1.1, photo: true},
	{role: auth.RoleSalesAdvisor, first: "Valeria", last: "Cáceres Núñez", gender: "F", doc: "40123005", joinOffset: -6, speed: 1.1, cancelBias: 1.2, weight: 1.0},
	{role: auth.RoleSalesAdvisor, first: "Renzo", last: "Huamán Quispe", gender: "M", doc: "40123006", joinOffset: -6, speed: 1.3, cancelBias: 1.4, weight: 0.9},
	{role: auth.RoleSalesAdvisor, first: "Patricia", last: "Vega Landa", gender: "F", doc: "40123007", joinFrac: 0.43, speed: 0.95, cancelBias: 0.9, weight: 0.9},
	{role: auth.RoleSalesAdvisor, first: "Andrés", last: "Villanueva Cruz", gender: "M", doc: "40123008", joinOffset: -6, leaveFrac: 0.64, speed: 1.15, cancelBias: 1.3, weight: 0.8},
}

// member is a team member once created.
type member struct {
	spec    memberSpec
	id      uuid.UUID
	actor   auth.Actor
	name    string
	joinAt  time.Time
	leaveAt *time.Time
	// activeFrom is when the account is activated and can work.
	activeFrom time.Time
}

// workingAt says whether the member can be given or can work a sale at t. Someone about to leave gets no new
// sales in their last two weeks.
func (m *member) workingAt(t time.Time) bool {
	if t.Before(m.activeFrom) {
		return false
	}
	return m.leaveAt == nil || t.Before(m.leaveAt.AddDate(0, 0, -14))
}

func fold(s string) string {
	return strings.NewReplacer("á", "a", "é", "e", "í", "i", "ó", "o", "ú", "u", "ñ", "n", "Á", "A", "É", "E", "Í", "I", "Ó", "O", "Ú", "U", "Ñ", "N").Replace(s)
}

func (m memberSpec) documentType() string {
	if m.real != nil {
		return m.real.DocumentType
	}
	return "DNI"
}

func (m memberSpec) email() string {
	if m.real != nil {
		return m.real.BusinessEmail
	}
	first := strings.Fields(fold(m.first))[0]
	last := strings.Fields(fold(m.last))[0]
	return strings.ToLower(first + "." + last + "@" + employeeDomain)
}

func (m memberSpec) phone(i int) string { return "+51 99" + digitsPad(1000100+i, 7) }

func digitsPad(n, width int) string {
	s := ""
	for i := 0; i < width; i++ {
		s = string(rune('0'+n%10)) + s
		n /= 10
	}
	return s
}

// clientSpec is one customer of the pool. A customer is created the first time a sale needs them.
type clientSpec struct {
	in            customers.CreateInput
	weight        float64 // how often they buy again
	neverActivate bool    // the welcome email never got answered: the portal account stays pending
}

func person(docType, doc, first, last, gender, nationality, phone string, weight float64) clientSpec {
	return clientSpec{weight: weight, in: customers.CreateInput{
		CustomerType: customers.TypeDiplomat, DocumentType: docType, DocumentNumber: doc,
		FirstName: first, LastName: last, Gender: gender, Nationality: nationality, Phone: phone,
		Email: "contacto." + strings.ToLower(doc) + "@" + customerDomain,
	}}
}

func org(kind, ruc, legal, nationality, phone, contactFirst, contactLast, job string, weight float64) clientSpec {
	return clientSpec{weight: weight, in: customers.CreateInput{
		CustomerType: kind, DocumentType: "RUC", DocumentNumber: ruc, LegalName: legal, Nationality: nationality,
		Phone: phone, Email: "contacto." + ruc + "@" + customerDomain,
		ContactFirstName: contactFirst, ContactLastName: contactLast, ContactJobTitle: job,
	}}
}

var clientSpecs = []clientSpec{
	org(customers.TypeEmbassy, "20601000011", "Embajada del Japón", "Japonesa", "+81 3 4400 0011", "Hiroshi", "Tanaka", "Agregado administrativo", 3),
	org(customers.TypeEmbassy, "20601000016", "Embajada de Canadá", "Canadiense", "+51 987 440 016", "Michael", "Roberts", "Oficial de administración", 3),
	org(customers.TypeEmbassy, "20601000021", "Embajada de Corea", "Coreana", "+82 2 4400 0021", "Min-jun", "Park", "Segundo secretario", 2),
	org(customers.TypeEmbassy, "20601000031", "Embajada de Alemania", "Alemana", "+49 30 4400 0031", "Katrin", "Vogel", "Jefa de administración", 2),
	org(customers.TypeEmbassy, "20601000032", "Embajada de Brasil", "Brasileña", "+55 11 4400 0032", "Rafael", "Monteiro", "Agregado administrativo", 2),
	org(customers.TypeEmbassy, "20601000033", "Embajada de España", "Española", "+34 91 440 0033", "Carmen", "Ibáñez", "Consejera administrativa", 2),
	org(customers.TypeEmbassy, "20601000034", "Embajada de Australia", "Australiana", "+51 956 440 034", "Hannah", "Cooper", "Oficial de logística", 1),
	org(customers.TypeEmbassy, "20601000035", "Embajada de Suiza", "Suiza", "+41 31 440 0035", "Lukas", "Brunner", "Primer secretario", 1),
	org(customers.TypeEmbassy, "20601000036", "Embajada de México", "Mexicana", "+52 55 4400 0036", "Gabriela", "Ortiz", "Agregada administrativa", 1),

	org(customers.TypeCatholicEntity, "20601000013", "Congregación Santa Rosa", "Peruana", "+51 1 440 0013", "Julián", "Mendoza", "Ecónomo", 2),
	org(customers.TypeCatholicEntity, "20601000037", "Arzobispado de Lima – Vicaría de Obras", "Peruana", "+51 1 440 0037", "Fernando", "Cabrera", "Ecónomo diocesano", 1),
	org(customers.TypeCatholicEntity, "20601000038", "Misioneros del Verbo Divino", "Alemana", "+49 30 4400 0038", "Thomas", "Keller", "Procurador", 1),
	org(customers.TypeCatholicEntity, "20601000039", "Hermanas de la Caridad", "Peruana", "+51 1 440 0039", "Rosa", "Alvarado", "Administradora", 1),

	org(customers.TypeOtherReligious, "20601000018", "Iglesia Evangélica Luz del Sur", "Peruana", "+51 1 440 0018", "Elías", "Quiroga", "Administrador", 1),
	org(customers.TypeOtherReligious, "20601000040", "Comunidad Bautista Betania", "Peruana", "+51 1 440 0040", "Samuel", "Paredes", "Tesorero", 1),
	org(customers.TypeOtherReligious, "20601000041", "Iglesia Adventista Central", "Peruana", "+51 1 440 0041", "Débora", "Salinas", "Administradora", 1),

	org(customers.TypeInternationalOrg, "20601000015", "Programa Regional de Salud", "Suiza", "+41 31 440 0015", "Karin", "Meier", "Jefa de logística", 2),
	org(customers.TypeInternationalOrg, "20601000020", "Fundación Andina de Cooperación", "Española", "+51 945 440 020", "Lucía", "Ferrer", "Coordinadora", 1),
	org(customers.TypeInternationalOrg, "20601000042", "Organización Internacional del Café", "Peruana", "+51 1 440 0042", "Marta", "Ibáñez", "Agregada administrativa", 1),
	org(customers.TypeInternationalOrg, "20601000043", "Oficina Regional de Cooperación Técnica", "Belga", "+32 2 440 0043", "Pieter", "Janssens", "Responsable de flota", 1),
	org(customers.TypeInternationalOrg, "20601000044", "Misión de Asistencia Humanitaria", "Noruega", "+47 21 440 044", "Ingrid", "Solberg", "Jefa de operaciones", 1),

	person("CE", "CE9000012", "Anne", "Dubois", "F", "Francesa", "+33 6 12 34 56 78", 1),
	person("CDI", "CDI9000014", "Ahmed", "Al Mansour", "M", "Emiratí", "+971 50 123 4567", 1),
	person("DNI", "90000017", "Rosa", "Huamán Cruz", "F", "Peruana", "+51 999 200 017", 1),
	person("PAS", "PAS9000019", "James", "Whitaker", "M", "Británica", "+51 977 200 019", 1),
	person("CE", "CE9000022", "Sofía", "Almeida Reyes", "F", "Brasileña", "+55 11 91234 0022", 1),
	person("PAS", "PAS9000023", "Hiroshi", "Tanaka Mori", "M", "Japonesa", "+51 966 200 023", 1),
	person("CE", "CE9000024", "Lucía Fernanda", "Rojas Díaz", "F", "Colombiana", "+57 300 123 0024", 1),
	person("DNI", "90000025", "Carlos Alberto", "Mendoza Ruiz", "M", "Peruana", "+51 999 200 025", 1),
	person("CDI", "CDI9000026", "Olivier", "Lefebvre", "M", "Belga", "+32 470 12 34 26", 1),
	person("PAS", "PAS9000027", "Elena", "Petrova", "F", "Rusa", "+51 955 200 027", 1),
	person("CE", "CE9000028", "Tomás", "Aguirre Lamas", "M", "Argentina", "+54 9 11 1234 0028", 1),
}

// Text pools, in Spanish like the application.
var (
	saleNotes = []string{
		"La agregaduría pidió acelerar el trámite aduanero.",
		"Cliente recurrente: ya compró con nosotros el año pasado.",
		"Primera cotización pedida por correo; prefiere recibir todo en PDF.",
		"Quiere el vehículo antes de la rotación de personal de fin de mes.",
		"Solicita accesorios de la línea original (protector de cárter y estribos).",
		"El comprador viaja pronto: confirmar la fecha de entrega con anticipación.",
		"Pago internacional: puede demorar por el banco emisor.",
		"Pidió el color exacto del vehículo anterior de la misión.",
	}
	taskNotes = []string{
		"Se coordinó por teléfono con la contraparte; falta confirmación por escrito.",
		"Documento recibido en baja resolución; se pidió una copia nueva.",
		"El cliente confirmó los datos por correo.",
		"Pendiente la respuesta de Toyota sobre la fecha de asignación.",
		"Se adelantó el trámite por pedido del cliente.",
	}
	reassignReasons = []string{
		"Redistribución de carga entre asesores.",
		"El asesor original está de vacaciones durante este trámite.",
		"El cliente pidió ser atendido por otra persona del equipo.",
	}
	restartReasons = []string{
		"La tarea se abrió por error mientras se esperaba la respuesta del cliente.",
		"Se inició antes de recibir los documentos; se reinicia para ordenar los plazos.",
	}
	reopenReasons = map[int]string{
		2:  "La declaración del cliente tenía la firma ilegible; se vuelve a cargar.",
		4:  "El voucher cargado no correspondía al depósito; se reemplaza.",
		5:  "Se subió una confirmación de pago incorrecta; se corrige.",
		6:  "Una de las facturas tenía el sello de otra operación; se vuelve a cargar.",
		8:  "El certificado aduanero estaba incompleto; se reemplaza.",
		10: "La TIVe cargada era una copia sin firma; se reemplaza.",
	}
	correctionReasons = []string{
		"El cliente agregó un kit de accesorios después de enviar la cotización.",
		"Se actualizó el monto de accesorios según la última cotización aceptada.",
	}
	cancelTexts = map[string][]string{
		"customer_withdrew": {
			"El cliente decidió esperar al próximo trimestre.",
			"El cliente desistió por un cambio de destino del personal.",
			"La misión pospuso la renovación de su flota.",
		},
		"payment_or_financing_failed": {
			"La transferencia internacional fue rechazada por el banco emisor.",
			"La embajada no logró liberar el presupuesto a tiempo.",
		},
		"unit_unavailable": {
			"Toyota no tiene la unidad en el color pedido y el cliente no aceptó otro.",
			"La versión se agotó en el lote asignado.",
		},
		"due_diligence_finding": {
			"La documentación del firmante no pudo validarse.",
			"La vigencia de poder presentada estaba vencida y no se regularizó.",
		},
		"registration_error": {
			"Error de inscripción registral que obligó a anular la operación.",
		},
		"other": {
			"Operación anulada por decisión conjunta con el cliente.",
			"Se duplicó con otra operación del mismo cliente.",
		},
	}
	cancelReopenReasons = []string{
		"El cliente retomó la compra y confirmó el pago.",
		"Se resolvió el problema que motivó la cancelación.",
	}
	mismatchReasons = map[string]string{
		"pana":    "Se descontó la comisión bancaria de la transferencia internacional.",
		"toyota":  "Diferencia por redondeo en la transferencia a Toyota.",
		"invoice": "La factura se emitió con un ajuste por tipo de cambio.",
	}
	repNames = [][2]string{
		{"Ana María", "Rojas Castillo"},
		{"Jorge", "Mendoza Vera"},
		{"Paula", "Núñez Pardo"},
		{"Ricardo", "Salas Gómez"},
		{"Claudia", "Benavides Lara"},
		{"Esteban", "Cornejo Ruiz"},
		{"Natalia", "Quispe Flores"},
		{"Mateo", "Arce Valdivia"},
	}
	releasePeople = []string{"Juan Pérez Linares", "Patricia Ugarte Mena", "Miguel Cárdenas Soto", "Lourdes Chávez Tello"}
	devices       = []string{
		"Chrome 126 · Windows 11", "Chrome 126 · macOS 14", "Edge 125 · Windows 10", "Safari 17 · macOS 14",
		"Firefox 127 · Windows 11", "Chrome 125 · Android 14", "Safari 17 · iOS 17",
	}
)
