# Propuesta de diseño UI/UX · GPP con identidad Colegio Mayor de Antioquia

**Fuente de marca:** `Manual de Comunicaciones y Mercadeo V7` (I.U. Colegio Mayor de Antioquia), páginas 22–34, más los activos entregados (`logo_colmayor_horizontal.png`, `logo_colmayor_blanco.png`, `escudo_colmayor.png`).

**Concepto:** plataforma institucional sobria y editorial. El azul institucional (`#172139`) funciona como superficie de marca (sidebar y panel de autenticación); el contenido vive sobre un lienzo claro y legible; los acentos teal/cian/lima/yellow/naranja se reservan para estados, gráficas y llamados a la acción. La tipografía Montserrat da coherencia entre títulos y texto corrido.

## 1. Paleta institucional (Manual p. 23)

| Token | Hex | Uso en la interfaz |
| --- | --- | --- |
| `colmayor-navy` | `#172139` | Superficie principal de marca, textos, botón primario |
| `colmayor-teal` | `#108181` | Acento principal, estados activos, foco, enlaces |
| `colmayor-lime` | `#B4C42C` | Detalles de marca, indicador activo en sidebar, selección |
| `colmayor-deep` | `#195855` | Estado exitoso / puntuaciones altas |
| `colmayor-cyan` | `#00AEAC` | Acentos secundarios, gráficas, etiquetas |
| `colmayor-yellow` | `#FBBB28` | Énfasis, ilustración de marca (reservado) |
| `colmayor-orange` | `#E9901E` | Advertencias / puntuaciones medias |
| `error` (accesible) | `#B42318` | Errores y puntuaciones bajas |
| `background` | `#F5F7F6` | Lienzo de contenido |
| `border` | `#D9E1E1` | Bordes y divisores |

Escalas derivadas (`50` a `950`) por color institucional para fondos suaves, badges y estados hover.

## 2. Tipografía (Manual p. 33)

- **Montserrat** para títulos y texto corrido (la familia que define el manual).
- Autoalojada en `frontend/public/fonts/*.woff2` (Regular 400, Medium 500, SemiBold 600, Bold 700, Italic 400) con `font-display: swap` y `preload` de Regular/SemiBold/Bold. Sin CDN externo de Google Fonts.
- Jerarquía: títulos con `tracking-tight` y `text-wrap: balance`; párrafos con `text-wrap: pretty`; etiquetas de sección en mayúsculas con `tracking` amplio.

## 3. Uso de marca (Manual p. 22, 25, 29, 32, 34)

- **Logo horizontal a color** (`logo-colmayor-horizontal.png`) sobre fondos claros: header móvil, cabecera de auth móvil.
- **Logo horizontal blanco** (`logo-colmayor-blanco.png`) sobre superficie azul institucional: panel lateral de autenticación y sidebar.
- **Escudo** (`escudo-colmayor.png`): favicon, icono de app y variante compacta del sidebar colapsado.
- Se conserva proporción, no se recolorea, no se aplican sombras ni fondos complejos; cuando el fondo no contrasta se usa un contenedor limpio.
- Pie institucional obligatorio: `Vigilada por el Ministerio de Educación Nacional · I.U. Colegio Mayor de Antioquia` en auth y shell.
- Activos optimizados en `frontend/public/brand/` (PNG con transparencia, tamaños web y versiones 64/128/256/512 del escudo).

## 4. Componentes y sistema visual

- **Superficies:** tarjetas blancas con radio 16px, borde `#D9E1E1`, sombra baja (`shadow-ambient`) y elevación sutil al hover.
- **Botones:** primario navy, secundario outline, ghost, destructivo; foco visible teal; tamaños 32/40/48px y touch targets ≥ 44px en móvil.
- **Badges:** variantes semánticas (éxito/deep teal, advertencia orange, error crimson, info cyan, neutro).
- **Gráficas:** series consistentes con la paleta institucional (`navy, teal, cyan, lime, yellow, orange`) en gauges, barras, líneas y comparaciones.
- **Formularios:** inputs con borde suave y anillo de foco teal; etiquetas asociadas; mensajes y estados de error con contraste AA.
- **Navegación:** sidebar navy con logo blanco, grupos (Principal / Gestión / Sistema), indicador activo teal + barra lima, colapsable a 64px con escudo. Bottom nav claro en móvil. Header claro con nombre del producto y estado de sesión.

## 5. Pantallas rediseñadas

| Pantalla | Archivo |
| --- | --- |
| Login (escritorio / móvil) | `screens/00-login-desktop.png`, `screens/00-login-mobile.png` |
| Registro | `screens/00-signup-desktop.png` |
| Dashboard + gauge + KPIs | `screens/01-dashboard.png` |
| Dashboard móvil | `screens/11-dashboard-mobile.png` |
| Resultados + gráficas | `screens/02-results.png` |
| Plan de acción | `screens/03-action-plans.png` |
| Historial | `screens/04-history.png` |
| Benchmarking | `screens/05-benchmarking.png` |
| Nueva evaluación | `screens/06-evaluate.png` |
| Asistente de evaluación (PA) | `screens/07-wizard.png` |
| Configuración y marca | `screens/08-settings.png` |
| Programación | `screens/09-schedules.png` |
| Comparación | `screens/10-compare.png` |

*Capturas generadas del build real del frontend servido por el contenedor Docker, con respuestas de API simuladas para mostrar estados con datos.*

## 6. Accesibilidad, rendimiento y responsividad

- Contraste AA en texto y estados; anillo de foco institucional (`#108181`) en todos los interactivos; enlace “Saltar al contenido”; `aria-label` en navegación e iconos.
- `prefers-reduced-motion` respetado.
- Carga diferida por ruta (`React.lazy` + `Suspense`) con loader de marca; fuentes y logos locales con caché inmutable en nginx; gzip activado; CSS/JS con hash.
- Responsive: sidebar fijo en escritorio, header + bottom nav en móvil, tablas con scroll horizontal y formularios apilados.

## 7. Cómo visualizarlo

- Abrir `docs/design-colmayor/index.html` en el navegador (galería con paleta y todas las pantallas), o
- revisar cada PNG en `docs/design-colmayor/screens/`.

## 8. Ajustes posibles sobre esta propuesta

- Reforzar o suavizar el uso de lima/cian en acentos (hoy usados con moderación).
- Cambiar el panel de autenticación por una foto institucional o textura autorizada si se cuenta con el activo.
- Incluir el distintivo “Acreditación en Alta Calidad” y logo de la Alcaldía de Medellín en el pie cuando se disponga de esos archivos oficiales (no se fabricaron versiones).
- Densidad de tablas y tarjetas (cómoda vs compacta) según preferencia de uso.
