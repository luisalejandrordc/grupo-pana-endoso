# Vehicle pictures

The seed uploads the pictures found here to the catalog bucket (R2 when configured), one set per color.

```
assets/vehicles/
├── catalog.json                     models, versions, prices and colors (edit freely)
├── hilux/
│   ├── blanco-super/
│   │   ├── main_view.jpg            required: the picture shown everywhere
│   │   ├── exterior_front.jpg       optional
│   │   ├── exterior_left.jpg
│   │   ├── exterior_right.jpg
│   │   ├── exterior_rear.jpg
│   │   └── interior.jpg
│   └── negro-mica/main_view.png
└── yaris/rojo-intenso/main_view.webp
```

- Folder names are the `slug` of the model and of the color in `catalog.json`.
- Files are JPEG, PNG or WebP, up to 5 MB each. The extension does not matter, the content is checked.
- File names are the viewpoints; case and `-` instead of `_` are accepted (`Main-View.jpg`).
- Run `make seed ARGS="-list-images"` to see every expected folder and which ones are already filled.
- A color without `main_view` gets a drawn placeholder. Pass `-require-photos` to fail instead.
- Every file is checked before the database is touched, so a bad picture is reported at the start.
