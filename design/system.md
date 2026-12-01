# Norte · Sistema visual

Sincronizado desde `public/board.css` y los estilos de portada de `public/index.html`, sin cambiar `public/`. La primera parte describe el sistema existente; la variante marrón al final rige solo para los prototipos `design/alta-y-correo/`.

## Colores base

| Token | Valor | Uso | Fuente |
| --- | --- | --- | --- |
| `--ink` | `#20212a` | Texto principal | `public/board.css` |
| `--muted` | `#626371` | Metadatos, ayuda y descripciones | `public/board.css` |
| `--line` | `#dddde5` | Separadores y bordes de panel | `public/board.css` |
| `--accent` | `#5535b7` | Acción principal, foco y selección | `public/board.css` |
| `--tint` | `#f0ebfc` | Fondo suave para selección y avisos | `public/board.css` |
| `--ground` | `#f6f6f9` | Fondo de la pantalla | `public/board.css` |

## Colores de componentes

Son literales del CSS, no propiedades personalizadas.

| Valor | Uso | Fuente |
| --- | --- | --- |
| `#ffffff` (`white` / `#fff`) | Superficies, texto sobre violeta | `public/board.css` |
| `#92929f` | Borde de botones y selectores | `public/board.css` |
| `#442893` | Primaria al pasar el cursor (nota: `public/acceso.html` usa `#452a9a` en su `<style>` local) | `public/board.css` |
| `#eeedf3` / `#474451` | Fondo y texto de avatar | `public/board.css` |
| `#f0edf5` | Navegación al pasar el cursor | `public/board.css` |
| `#eae8f0` / `#514d61` | Fondo y texto de etiqueta de muestra | `public/board.css` |
| `#fafafd` / `#e8e8ef` / `#eeeef3` | Cabecera y líneas de tabla | `public/board.css` |
| `#f7f4fd` | Fila al pasar el cursor | `public/board.css` |
| `#f7f6fa` / `#484350` / `#d9d5e3` | Fondo, texto y borde del estado neutro | `public/board.css` |
| `#4f309e` / `#d1c5f1` | Texto y borde del estado violeta sobre `--tint` | `public/board.css` |
| `#f6f5f8` / `#51456e` | Fondo de aviso neutro y texto de aviso violeta | `public/board.css` |
| `#c4b6e6` | Borde del enlace destacado | `public/board.css` |
| `#fcfcfe` | Fondo del acceso al detalle en móvil | `public/board.css` |
| `#8f272c` / `#fce9e8` / `#f1c6c5` | Prioridad Alta: texto, fondo y borde | `public/board.css` |
| `#754614` / `#fff2d6` / `#ebd19a` | Prioridad Media: texto, fondo y borde | `public/board.css` |
| `#275c49` / `#e8f5ef` / `#c7e5d7` | Prioridad Baja: texto, fondo y borde | `public/board.css` |
| `#faf8ff` / `#cfc7e6` / `#ada0d5` | Fondo, borde y borde al pasar del selector de equipo | `public/board.css` |
| `#f5f3f8` / `#514b60` / `#dfdce7` | Fondo, texto y borde del rol integrante | `public/board.css` |
| `#ecebf1` / `#514b60` / `#cfcbd8` | Fondo, texto y borde del estado cancelado | `public/board.css` |
| `#d5d2e0` | Borde del acceso a integrantes en el menú de equipo | `public/board.css` |
| `#23513d` / `#eff8f2` / `#bcdcc8` | Texto, fondo y borde de confirmación guardada | `public/board.css` |
| `#8c1d1d` | Texto de cerrar sesión y error de acceso | `public/board.css` + `public/acceso.html` |
| `#1c6b3a` | Texto de éxito en acceso | `public/acceso.html` |
| `#fbfaff` | Fondo de input con foco visible | `public/board.css` |

## Tipografía

| Valor | Uso | Fuente |
| --- | --- | --- |
| `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` | Única pila; cuerpo `15px/1.5` | `public/board.css` |
| `30px/1.2`, `32px` en móvil | Título de página; `letter-spacing: -1px` | `public/board.css` |
| `24px/1.3`, `23px/1.3`, `17px` | Encabezados de panel, bandeja y tarjeta | `public/board.css` |
| `21px`, `20px` | Marca e ícono de navegación | `public/board.css` |
| `15px`, `14px`, `13px`, `12px`, `11px`, `10px` | Cuerpo, descripción, control, ayuda, ceja y dato compacto | `public/board.css` |
| `400`, `600`, `650`, `700`, `750` | Pesos declarados según el componente | `public/board.css` |
| `44px/1.08`, `34px` en móvil | Título de portada; `letter-spacing: -1.2px` | `public/index.html` |
| `16px` | Texto introductorio de portada | `public/index.html` |

## Espaciado y adaptación

| Valores | Uso observado | Fuente |
| --- | --- | --- |
| `4px`, `6px`, `7px`, `8px`, `9px`, `10px` | Separaciones compactas, navegación, etiquetas y controles | `public/board.css` |
| `12px`, `13px`, `14px`, `15px`, `16px`, `17px`, `18px` | Relleno y separación de controles, avisos y tarjetas | `public/board.css` |
| `20px`, `22px`, `24px`, `26px`, `40px` | Márgenes de encabezado y relleno de paneles o página | `public/board.css` |
| `1150px`, `850px` | Ajuste intermedio y reorganización móvil del tablero | `public/board.css` |
| `1280px`, `900px` | Ancho máximo de la portada y punto de apilado | `public/index.html` |
| `28px`, `32px`, `48px`, `56px`, `64px` | Separación de los pasos, tamaño del número y rellenos de la portada | `public/index.html` |

## Radios y sombras

| Grupo | Valores | Uso | Fuente |
| --- | --- | --- | --- |
| Radios | `2px`, `4px`, `5px`, `6px`, `7px`, `8px`, `10px`, `12px`, `50%`, `999px` | Tarea, muestra, estado, selector, botón/aviso, marca, panel, avatar, insignias de prioridad y rol | `public/board.css` |
| Sombra | `inset 3px 0 var(--accent)` | Marca interna de fila seleccionada; sin sombra elevada en paneles | `public/board.css` |
| Sombra | `0 1px 2px rgb(32 33 42 / 8%)`, `0 1px 2px rgb(32 33 42 / 10%)` | Elevación mínima de insignias de rol y prioridad | `public/board.css` |
| Sombra | `0 3px 16px rgb(32 33 42 / 10%)` | Aviso flotante de tablero | `public/board.css` |
| Sombra | `0 8px 30px rgb(32 33 42 / 16%)`, `0 8px 32px rgb(32 33 42 / 18%)` | Panel de cambio de equipo y diálogo de creación | `public/board.css` |

## Reglas de componentes

- Encabezado blanco, marca Norte con la «n» de 31 × 31 en violeta y contexto discreto.
- Panel blanco, borde de 1px y radio de `10px`; un borde violeta de 3px identifica el panel de detalle. Los avisos agrupados usan radio de `7px`.
- Botón principal violeta con texto blanco; controles secundarios blancos y borde `#92929f`. Los botones parten de `44px` de alto; los selectores de formulario, de `46px`. Hover primario `#442893` en tablero (`public/acceso.html` usa `#452a9a`: unificar al portar).
- Prioridades con etiqueta explícita y borde propio: Alta `#8f272c` sobre `#fce9e8`, Media `#754614` sobre `#fff2d6`, Baja `#275c49` sobre `#e8f5ef`. Radio `999px`, sombra mínima.
- Roles: integrante `#514b60` sobre `#f5f3f8`; coordinación `#4f309e` sobre `--tint` con borde `#d1c5f1`. No usar solo color para distinguir.
- Selector de equipo: resumen `#faf8ff` con borde `#cfc7e6`, panel blanco con sombra `0 8px 30px`; confirmación guardada `#23513d` sobre `#eff8f2` con borde `#bcdcc8`.
- Estados con etiqueta explícita. El cancelado usa `#514b60` sobre `#ecebf1` con borde `#cfcbd8`. El borde tenue separa contenido, no identifica por sí solo un control.
- Foco visible con borde `3px` violeta y separación `3px`. A `850px` se apilan las tarjetas del tablero y se simplifica el contexto.
- Portada: un botón principal de `48px` de alto como mínimo, numeración de pasos de `32px` en violeta suave y video con radio `8px`. En móvil, el contenido se apila.
- No agregar movimiento innecesario. Respetar `prefers-reduced-motion`.

## Movimiento

| Token | Valor | Uso | Fuente |
| --- | --- | --- | --- |
| `--ease-out-quint` | `cubic-bezier(0.22, 1, 0.36, 1)` | Entrada de paneles y ajuste de la grilla | `public/board.css` |
| `150ms`, `220ms`, `240ms`, `260ms`, `320ms` | Transición de color, entradas de paneles y transiciones de grilla | `public/board.css` |

## Variante aprobada solo para prototipos `alta-y-correo`

A pedido, las seis pantallas de `design/alta-y-correo/` usan marrón cálido en vez del violeta de la app. No cambia `public/`.

| Token prototipo | Valor | Reemplaza en la app | Uso en el prototipo |
| --- | --- | --- | --- |
| `--accent` | `#8a6042` | `#5535b7` | Acción principal, foco, marca y selección |
| hover primario | `#754b31` | `#442893` | Primaria al pasar el cursor |
| `--tint` | `#f5ebe0` | `#f0ebfc` | Fondo suave de selección y avisos |
| texto sobre tint | `#60442f` | `#4f309e` / `#51456e` | Texto y estados sobre el fondo cálido |
| borde cálido | `#dcc8b8` | `#d1c5f1` / `#d9d5e3` | Bordes y etiquetas sobre el tint cálido |
| muestra | `#eee2d5` / `#60442f` | `#eae8f0` / `#514d61` | Etiqueta de simulación |

Contrastes medidos: `#8a6042` sobre blanco `5.23`, sobre `#f6f6f9` `4.84`; `#60442f` sobre `#f5ebe0` `7.54`; `#8a6042` sobre `#f5ebe0` `4.44` (solo decorativo/selección con etiqueta legible). El remitente del equipo en `06` aplica a invitaciones y avisos, con respaldo verificado de Norte; no cambia los enlaces de alta nueva ni inicio de sesión.
