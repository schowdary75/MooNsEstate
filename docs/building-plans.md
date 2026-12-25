# Building plan import

On Project cockpit → Availability, select Upload plans. Inventory managers can add several sheets, inspect the generated 3D volumes, switch to Show drawing, exclude incorrect units and draw missing outlines. Match the exact existing block and unit labels. Floor zero is ground. Use Repeat a typical floor on a floor numbered 101, 102, etc. to populate upper levels. Review each sheet before saving.

The browser reads the files locally. Saving sends reviewed polygons, floor numbers, block names, unit numbers and matching inventory IDs. Existing prices, statuses and agreements stay intact. New units start Blocked and need review before release. The inventory query refreshes every 15 seconds while active. Unmapped units remain in the register. Attach an approved GLB to show a detailed unit interior.

## Input guidance

- PDF supports up to 32 sheets. Use clear closed unit perimeters with a single unit number inside each. Scanned pages and PNG, WebP and JPEG images use local English OCR. Deskew photos first.
- DWG and ASCII DXF support model-space polylines and text. Export flattened, labelled unit outlines for best results. Nested inserts, dimensions, complex curves, hatches, proxy objects and external references can need CAD preparation.
- IFC uses the projected convex envelope of each represented IfcSpace, with building and storey membership where present. Check that spaces represent saleable units before saving. Room-only models need consolidation.
- Maximum 60 MB per file and 500 units per save. Blocks are placed side by side. Sheets are normalized separately, and heights are schematic. Verify inferred floors and nearby block headings. This is an availability viewer, unsuitable for taking measurements or authorizing construction.

## Deployment

Back up the database, apply the additive nullable inventory footprint migration, regenerate Prisma and serve the Vite build including plan-assets with WebAssembly and JavaScript MIME types. Check worker policy and run the reader tests with representative approved plans before production. Review the third-party distribution obligations before release, especially the [LibreDWG Web decoder](https://github.com/mlightcad/libredwg-web) 0.10.1 (GPL-3.0), [web-ifc](https://github.com/ThatOpen/engine_web-ifc) and their bundled WebAssembly files. The source files and OCR language data are not sent to an online conversion service.
