package main

import (
	"endosoflow/internal/customers"
	"endosoflow/internal/tasks"
	"fmt"
	"strings"
)

// finance is the money of one sale. The application checks that the pieces add up (the deposit matches the
// quote, the payment to Toyota matches the final amount, the invoices match what was agreed), so the seed
// computes them once and every task quotes the same numbers.
type finance struct {
	toyota0, commission0, accessory, release, quoted cents
	toyota1, commission1                             cents // final amounts, after task 3
}

func (s *seeder) newFinance(reference cents, p *plan) finance {
	price := float64(reference) / 100 * s.rng.between(0.97, 1.03)
	var f finance
	f.toyota0 = roundTo(price*0.885, 10)
	f.commission0 = roundTo(price*s.rng.between(0.055, 0.085), 10)
	f.accessory = roundTo(s.rng.between(150, 2400), 10)
	if s.rng.chance(0.3) {
		f.accessory += 50 // some quotes carry cents
	}
	f.release = dollars(pick(s.rng, []float64{650, 800, 950, 1100, 1250}))
	f.quoted = f.toyota0 + f.commission0 + f.accessory + f.release

	// Toyota's final price sometimes differs a little from the first estimate, and the commission absorbs it.
	var delta cents
	if s.rng.chance(0.6) {
		delta = dollars(float64(10 * (5 + s.rng.IntN(56))))
		if s.rng.chance(0.4) {
			delta = -delta
		}
	}
	f.toyota1 = f.toyota0 + delta
	f.commission1 = f.commission0 - delta
	return f
}

// since returns a date a few days before the clock, but never before the sale existed.
func (s *seeder) since(st *saleState, maxBack float64) string {
	t := s.clk.t.Add(-days(s.rng.between(0, maxBack)))
	if t.Before(st.createdAt) {
		t = st.createdAt
	}
	return date(t)
}

func invoiceData(number, day string, amount cents, reason string) map[string]any {
	m := map[string]any{"number": number, "date": day, "amount": usd(amount)}
	if reason != "" {
		m["mismatchReason"] = reason
	}
	return m
}

// prepare invents every value the task asks for, registers the unique ones, and returns them in groups: the
// task is saved in steps over its duration, the way a person fills it in.
func (s *seeder) prepare(st *saleState, n int) []map[string]any {
	p, f, rec := st.p, &st.fin, st.rec
	switch n {
	case 1:
		return []map[string]any{
			{"initialToyotaAmount": usd(f.toyota0), "initialCommission": usd(f.commission0)},
			{"accessoryAmount": usd(f.accessory), "releaseProcessingAmount": usd(f.release)},
		}
	case 2:
		in := st.cl.spec.in
		docType, doc, first, last := in.DocumentType, in.DocumentNumber, in.FirstName, in.LastName
		if in.CustomerType != customers.TypeDiplomat && in.DocumentType == "RUC" {
			rep := pick(s.rng, repNames)
			first, last, docType = rep[0], rep[1], "DNI"
			doc = s.fresh("signer", func() string { return "8" + s.rng.digits(7) })
		}
		rec["signer"] = first + " " + last
		rec["signerDoc"] = docType + " " + doc
		pep, ddc := "no_pep", "general"
		if s.rng.chance(0.06) {
			pep, ddc = pick(s.rng, []string{"pep", "related_to_pep"}), "reinforced"
		} else if s.rng.chance(0.1) {
			ddc = "reinforced"
		}
		rec["pep"], rec["ddc"] = pep, ddc
		return []map[string]any{
			{"signerDocumentType": docType, "signerDocumentNumber": doc, "signerFirstName": first, "signerLastName": last, "signerNameSource": "manual"},
			{"pepStatus": pep, "ddcRegime": ddc},
		}
	case 3:
		prefix := pick(s.rng, []string{"JTM", "MR0", "JTD", "MHF"})
		rec["series"] = s.fresh("series", func() string { return "S" + s.rng.digits(8) })
		rec["vin"] = s.fresh("vin", func() string { return prefix + s.rng.from("ABCDEFGHJKLMNPRSTUVWXYZ0123456789", 14) })
		return []map[string]any{
			{"vehicleSeries": rec["series"], "vin": rec["vin"]},
			{"finalToyotaAmount": usd(f.toyota1)},
		}
	case 4:
		rec["bank4"] = pick(s.rng, []string{"bcp", "bbva", "scotiabank", "interbank"})
		rec["tx4"] = s.fresh("tx|"+rec["bank4"], func() string { return s.rng.digits(9) })
		deposit, data := f.quoted, map[string]any{"paymentDate": s.since(st, 3)}
		rec["date4"] = data["paymentDate"].(string)
		if p.mismatchPana {
			deposit -= dollars(float64(15 + s.rng.IntN(31)))
			data["mismatchReason"] = mismatchReasons["pana"]
		}
		data["depositedAmount"] = usd(deposit)
		rec["amount4"] = usd(deposit)
		return []map[string]any{{"bank": rec["bank4"], "transactionNumber": rec["tx4"]}, data}
	case 5:
		rec["bank5"] = pick(s.rng, []string{"bcp", "bbva", "scotiabank", "interbank"})
		rec["tx5"] = s.fresh("tx|"+rec["bank5"], func() string { return s.rng.digits(9) })
		deposit, data := f.toyota1, map[string]any{"paymentDate": s.since(st, 2)}
		rec["date5"] = data["paymentDate"].(string)
		if p.mismatchToyota {
			deposit -= dollars(10)
			data["mismatchReason"] = mismatchReasons["toyota"]
		}
		data["depositedAmount"] = usd(deposit)
		rec["amount5"] = usd(deposit)
		return []map[string]any{{"bank": rec["bank5"], "transactionNumber": rec["tx5"]}, data}
	case 6:
		day := s.since(st, 2)
		number := func(series string) string {
			return fmt.Sprintf("%s-%06d", series, s.next("invoice|"+series, 100+s.rng.IntN(400)))
		}
		accessory := f.accessory
		reason := ""
		if p.mismatchIn {
			accessory += dollars(25)
			reason = mismatchReasons["invoice"]
		}
		rec["inv_toyota"], rec["inv_commission"] = number("F001"), number("F002")
		rec["inv_accessories"], rec["inv_release"] = number("F003"), number("F004")
		rec["inv_amount_accessories"] = usd(accessory)
		rec["inv_date"] = day
		return []map[string]any{
			{"toyota": invoiceData(rec["inv_toyota"], day, f.toyota1, ""), "commission": invoiceData(rec["inv_commission"], day, f.commission1, "")},
			{"accessories": invoiceData(rec["inv_accessories"], day, accessory, reason), "releaseProcessing": invoiceData(rec["inv_release"], day, f.release, "")},
		}
	case 8:
		rec["dam"] = s.fresh("dam", func() string {
			return fmt.Sprintf("118-%d-10-%06d", s.clk.t.In(lima).Year(), s.rng.IntN(1000000))
		})
		rec["customs"] = pick(s.rng, []string{"callao_maritima", "callao_maritima", "chancay"})
		rec["channel"] = []string{"green", "orange", "red"}[s.rng.weighted([]float64{62, 28, 10})]
		return []map[string]any{{"damNumber": rec["dam"], "customsOffice": rec["customs"]}, {"controlChannel": rec["channel"]}}
	case 9:
		rec["handler"] = pick(s.rng, releasePeople)
		return []map[string]any{{"personInCharge": rec["handler"]}}
	case 10:
		rec["plate"] = s.fresh("plate", func() string { return s.rng.from("ABCDEFGHJKLMNPRSTUVWXYZ", 3) + s.rng.digits(3) })
		rec["registered"] = s.since(st, 2)
		return []map[string]any{{"licensePlate": rec["plate"]}, {"registrationDate": rec["registered"]}}
	case 11:
		return []map[string]any{{"pdsTransferDate": s.since(st, 1)}}
	case 12:
		rec["order"] = fmt.Sprintf("OS-%d", s.next("order", 4100+s.rng.IntN(200)))
		rec["completed"] = s.since(st, 2)
		return []map[string]any{{"serviceOrderNumber": rec["order"]}, {"equipmentCompletionDate": rec["completed"]}}
	case 13:
		rec["delivered"] = date(s.clk.t)
		chunk := map[string]any{"deliveryDate": rec["delivered"]}
		if s.rng.chance(0.35) {
			return []map[string]any{{"surquilloTransferDate": s.since(st, 1)}, chunk}
		}
		return []map[string]any{chunk}
	}
	return nil // task 7 has no data, only documents
}

// documentFile makes the file for one upload slot: a small PDF (or workbook) that quotes the sale's real data.
func (s *seeder) documentFile(st *saleState, n int, slot tasks.DocumentSlot, variant string) (string, []byte) {
	rec, f := st.rec, st.fin
	sale := st.sale
	vehicle := fmt.Sprintf("%s %s - %s", sale.Vehicle.Model, sale.Vehicle.Version, sale.Vehicle.Color)
	header := []string{
		"Grupo Pana - Operación de endoso vehicular",
		"Venta: " + sale.Code,
		"Cliente: " + st.cl.name + " (" + st.cl.spec.in.DocumentType + " " + st.cl.spec.in.DocumentNumber + ")",
		"Vehículo: " + vehicle,
		"Fecha de emisión: " + date(s.clk.t),
		"",
	}
	footer := []string{"", "Documento de demostración generado por el script seed."}
	if variant != "" {
		footer = append([]string{"", "Versión corregida del documento."}, footer...)
	}
	line := func(label string, value any) string { return fmt.Sprintf("%s: %v", label, value) }
	var body []string
	switch slot.SlotCode {
	case "quotation_pdf":
		body = []string{
			line("Precio del vehículo (Toyota)", "USD "+usd(f.toyota0)), line("Comisión", "USD "+usd(f.commission0)),
			line("Accesorios", "USD "+usd(f.accessory)), line("Trámite de liberación", "USD "+usd(f.release)),
			line("Total cotizado", "USD "+usd(f.quoted)),
		}
	case "quotation_excel":
		rows := [][]any{
			{"Concepto", "Monto (USD)"},
			{"Vehículo (Toyota)", usd(f.toyota0)},
			{"Comisión", usd(f.commission0)},
			{"Accesorios", usd(f.accessory)},
			{"Trámite de liberación", usd(f.release)},
			{"Total", usd(f.quoted)},
		}
		return "Cotizacion_" + sale.Code + ".xlsx", simpleXLSX("Cotización", rows)
	case "signer_identity_scan":
		body = []string{line("Firmante", rec["signer"]), line("Documento", rec["signerDoc"])}
	case "customer_knowledge_affidavit":
		body = []string{
			line("Declarante", rec["signer"]), line("Condición PEP", rec["pep"]), line("Régimen de debida diligencia", rec["ddc"]),
			"El declarante afirma que la información entregada es veraz.",
		}
	case "power_of_attorney":
		body = []string{line("Representante", rec["signer"]), "Poder vigente para operaciones de compra y endoso vehicular."}
	case "unit_settlement":
		body = []string{
			line("Serie", rec["series"]), line("VIN", rec["vin"]), line("Monto final Toyota", "USD "+usd(f.toyota1)),
			line("Comisión final", "USD "+usd(f.commission1)),
		}
	case "pana_payment_voucher":
		body = []string{
			line("Banco", strings.ToUpper(rec["bank4"])), line("N.º de operación", rec["tx4"]), line("Fecha de pago", rec["date4"]),
			line("Monto depositado", "USD "+rec["amount4"]),
		}
	case "toyota_payment_voucher", "toyota_payment_confirmation":
		body = []string{
			line("Banco", strings.ToUpper(rec["bank5"])), line("N.º de operación", rec["tx5"]), line("Fecha de pago", rec["date5"]),
			line("Monto pagado a Toyota", "USD "+rec["amount5"]),
		}
	case "invoice_toyota":
		body = []string{line("Factura", rec["inv_toyota"]), line("Fecha", rec["inv_date"]), line("Importe", "USD "+usd(f.toyota1))}
	case "invoice_commission":
		body = []string{line("Factura", rec["inv_commission"]), line("Fecha", rec["inv_date"]), line("Importe", "USD "+usd(f.commission1))}
	case "invoice_accessories":
		body = []string{line("Factura", rec["inv_accessories"]), line("Fecha", rec["inv_date"]), line("Importe", "USD "+rec["inv_amount_accessories"])}
	case "invoice_release_processing":
		body = []string{line("Factura", rec["inv_release"]), line("Fecha", rec["inv_date"]), line("Importe", "USD "+usd(f.release))}
	case "endorsed_documents":
		body = []string{"Se adjuntan los documentos endosados a nombre del cliente:", "Factura, certificado de conformidad y declaración jurada de importación."}
	case "deposit_order":
		body = []string{line("DAM", rec["dam"]), line("Aduana", rec["customs"])}
	case "customs_certificate":
		body = []string{line("DAM", rec["dam"]), line("Aduana", rec["customs"]), line("Canal de control", rec["channel"])}
	case "tive_document":
		body = []string{line("Placa", rec["plate"]), line("VIN", rec["vin"]), line("Fecha de inscripción", rec["registered"])}
	case "service_order":
		body = []string{line("Orden de servicio", rec["order"]), line("Equipamiento completado", rec["completed"])}
	case "signed_delivery_record":
		body = []string{
			line("Fecha de entrega", rec["delivered"]), line("Placa", rec["plate"]), line("VIN", rec["vin"]),
			"Recibí conforme el vehículo descrito: ______________________",
		}
	default:
		body = []string{slot.Label}
	}
	lines := append(append(header, body...), footer...)
	name := fmt.Sprintf("%s_%s.pdf", strings.ReplaceAll(slot.SlotCode, "_", "-"), sale.Code)
	if variant != "" {
		name = fmt.Sprintf("%s_%s_corregido.pdf", strings.ReplaceAll(slot.SlotCode, "_", "-"), sale.Code)
	}
	return name, simplePDF(slot.Label, lines)
}
