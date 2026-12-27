# 3 propuestas de diseño frontend · GPP Colegio Mayor de Antioquia

Todas usan la identidad del Manual de Comunicaciones y Mercadeo V7: paleta institucional (`#172139`, `#108181`, `#B4C42C`, `#195855`, `#00AEAC`, `#FBBB28`, `#E9901E`), tipografía Montserrat, logos oficiales sin deformar/recolorear y pie “Vigilada por el Ministerio de Educación Nacional · I.U. Colegio Mayor de Antioquia”.

Galería visual: `index.html`. Capturas: `screens/`.

## A · Editorial institucional (implementada en la app)
- Sidebar azul institucional con logo blanco y barra lima en el activo; lienzo claro; login split-screen azul/formulario.
- Fortalezas: identidad fuerte, sobria, jerarquía clara.
- A considerar: el sidebar oscuro ocupa 256px y pesa visualmente en pantallas medianas.
- Mockup: implementación real en `frontend/`; capturas en `../design-colmayor/` y `screens/a-*.png`.

## B · Académico claro (mockup navegable)
- Papel marfil `#F7F5EF`, cabecera blanca con logo horizontal positivo, sidebar blanca con activo teal, tarjetas con líneas de acento lima/teal/cian/naranja, login en tarjeta de dos columnas bajo cabecera institucional.
- Fortalezas: liviana, editorial, muy legible; sensación académica/documental.
- A considerar: menor impacto de marca inicial; exige disciplina de espacios y jerarquía.
- Archivos: `b-academico-claro/login.html`, `b-academico-claro/dashboard.html`.

## C · Data-first moderno (mockup navegable)
- Top nav azul sin sidebar, hero con degradado institucional y tarjetas KPI flotantes tipo bento; acentos cian/lima/naranja; login inmersivo en azul con tarjeta central y detalle de color.
- Fortalezas: más ancho útil para gráficas/tablas; aspecto contemporáneo; KPIs y benchmarking protagonistas.
- A considerar: más estímulo visual; en móvil la navegación superior necesita menú colapsable.
- Archivos: `c-data-moderno/login.html`, `c-data-moderno/dashboard.html`.

## Recomendación
- **A**: conservar lo implementado si se prioriza formalidad y cero retrabajo.
- **B**: mejor equilibrio para uso diario liviano y lectura de resultados.
- **C**: preferida si el producto se orienta a tableros analíticos y benchmarking.

Todas cumplen el manual; la decisión es de dirección visual, no de marca.

---

## D · Minimalista editorial (mockup navegable)
- Blanco casi puro, rail lateral de 72px con escudo, cifras grandes separadas por líneas finas y tablas limpias; login tipográfico sin tarjeta con inputs de línea inferior.
- Fortalezas: máxima claridad, elegancia, menos ruido visual.
- A considerar: poco despliegue de marca; depende de jerarquía tipográfica.
- Archivos: `d-minimalista-editorial/login.html`, `d-minimalista-editorial/dashboard.html`.

## E · Teal bento (mockup navegable)
- Sidebar verde azulado profundo/degradado con logo blanco; dashboard bento con tarjeta hero degradada, gauge circular y KPIs en lima/cian; login split teal con formulario amplio.
- Fortalezas: identidad viva y contemporánea, jerarquiza el índice de salud.
- A considerar: más color; el bento exige cuidado responsive.
- Archivos: `e-teal-bento/login.html`, `e-teal-bento/dashboard.html`.

## F · Portal institucional (mockup navegable)
- Barra de utilidad, cabecera con navegación horizontal, breadcrumb, banner azul, tablas densas y columna lateral con ficha del establecimiento, planes y enlaces rápidos; login con banner navy y tarjeta superpuesta.
- Fortalezas: familiar, muy informativa, estructura clara de portal universitario.
- A considerar: más densa en móvil; menos producto SaaS, más intranet.
- Archivos: `f-portal-institucional/login.html`, `f-portal-institucional/dashboard.html`.
