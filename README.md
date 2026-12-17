# FriendlyCas · Casino Chino Peruano

Juego web por turnos para **2 a 8 personas** en una sala privada. Cada jugador usa su propio navegador. Se gana con la menor cantidad de puntos y se admite victoria compartida.

La [especificación funcional v1.4](./docs/casino_chino_especificacion_funcional_v1_4.md) añade el compromiso del armador: quien arma debe volver a armar o llevar su armada. Se conservan la [v1.3](./docs/casino_chino_especificacion_funcional_v1_3.md), que permitió crear o extender una armada con una suma aunque la carta elegida pueda llevar, la [v1.2](./docs/casino_chino_especificacion_funcional_v1_2.md), que lo permitía solo para extender, la [v1.1](./docs/casino_chino_especificacion_funcional_v1_1.md), que precisó la elección entre llevar una armada y extenderla, y el [texto original v1.0](./docs/casino_chino_especificacion_funcional_v1_0.md).

## Iniciar

Probado en Windows con Node.js 24 y pnpm 11. Desde la raíz del proyecto, instala las dependencias y compila la web.

```powershell
pnpm install --frozen-lockfile
pnpm build
```

Elige **un modo** según dónde estén los participantes.

| Modo | Comando | Cómo entrar |
| --- | --- | --- |
| En una PC | `pnpm start` | Abre [la aplicación local](http://127.0.0.1:4173) en dos navegadores o en una ventana normal y otra privada. |
| En la misma red Wi-Fi de confianza | `pnpm start:wifi` | Abre en **todos** los dispositivos la dirección `https://…` que muestra la terminal y acepta el aviso del certificado. La PC debe seguir encendida y conectada. |
| Por internet | [Desplegar en Render](#desplegar-en-render) | Abre la dirección `https://….onrender.com` del servicio. No depende de que tu PC siga encendida. |
| Desarrollo | `pnpm dev` | Vite muestra la URL y reenvía Socket.IO al servidor del puerto 4173. Detén primero el servidor local con Ctrl+C si ocupa ese puerto. |

### HTTPS con certificado propio

Los navegadores solo entregan el micrófono y la cámara a páginas HTTPS, salvo en la misma PC que sirve el juego. Por eso el modo Wi-Fi, y cualquier `HOST` que no sea local, se sirve por HTTPS con un certificado que firma tu propia PC.

- Cada navegador muestra un aviso la primera vez porque ninguna autoridad respalda ese certificado. En Chrome y Edge elige **Avanzado** y luego **Continuar**. En Safari elige **Mostrar detalles** y luego **visitar este sitio web**.
- Quien escriba la dirección sin `https://` es redirigido en el mismo puerto.
- El certificado se guarda en `~/.friendlycas/tls`, dura 397 días y se renueva solo cuando caduca o cuando cambia la dirección de la PC. En ese caso el aviso vuelve a aparecer.
- `pnpm start:wifi --http` sirve sin HTTPS. No hay aviso, pero los demás dispositivos no pueden usar micrófono ni cámara.

El modo Wi-Fi escucha en la dirección IPv4 privada del adaptador inalámbrico. Si hay varios adaptadores o tienen otro nombre, asigna la IP deseada a `$env:HOST` y ejecuta `pnpm start`. Para personalizar el puerto usa `$env:PORT`. Evita ejecutar dos procesos sobre la misma carpeta de salas. Ningún comando cambia el firewall ni publica el juego en internet. Las redes que aíslan dispositivos pueden impedir la conexión.

### Desplegar en Render

El archivo [`render.yaml`](./render.yaml) describe el servicio completo. Instala, compila y arranca con `pnpm start:hosted`, que sirve HTTP porque Render ya atiende HTTPS con un certificado reconocido.

1. En el panel de Render elige **New > Blueprint** y selecciona este repositorio.
2. Revisa la región antes de confirmar, porque después no se puede cambiar.
3. Cuando termine el primer despliegue, abre la dirección `https://….onrender.com` del servicio. Cada cambio que llegue a `main` se despliega solo.

| Variable | Valor en `render.yaml` | Para qué sirve |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Acepta las conexiones que entrega Render. El puerto llega en `PORT`. |
| `FRIENDLYCAS_DATA_DIR` | `.friendlycas/rooms` | Carpeta de las salas guardadas. |
| `ICE_SERVERS` | Dos servidores STUN públicos | Lista JSON de servidores STUN y TURN para la voz y el video. |

Con el plan gratuito conviene saber tres cosas.

- **El servicio se duerme** tras 15 minutos sin tráfico y la siguiente visita tarda cerca de un minuto. Según la documentación de Render, los mensajes de las conexiones abiertas cuentan como tráfico, así que no debería dormirse mientras alguien tenga la mesa abierta.
- **Las salas no sobreviven** a un reinicio, a un despliegue ni a que el servicio se duerma, porque el disco es temporal. Con un plan de pago puedes activar el disco que está comentado en `render.yaml`.
- **Una sola instancia.** El guardado en archivos no admite repartir las salas entre varias.

La voz y el video siguen viajando directo entre los navegadores. Los servidores STUN solo le dicen a cada navegador cuál es su dirección pública, y con eso conectan la mayoría de las redes de casa. Las redes de datos móviles y las de oficina suelen necesitar un servidor de relevo TURN, que Render no puede alojar. Contrata uno aparte y añádelo a `ICE_SERVERS`.

```json
[
  { "urls": ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] },
  { "urls": "turn:turn.example.org:3478", "username": "usuario", "credential": "clave" }
]
```

El usuario y la clave del TURN llegan a cada navegador que abre el sitio, así que usa credenciales que puedas renovar. Si `ICE_SERVERS` no es una lista válida, el servidor lo indica en el registro y la voz y el video quedan limitados a la misma red.

Para otro servicio con Node y WebSocket sirven las mismas variables y el mismo comando de arranque.

## Jugar con amigos

1. Escribe tu nombre y pulsa **Crear sala**. Invita mediante el código de seis caracteres o el enlace disponible en el modo de red.
2. Los demás abren el sitio y eligen **Unirme con código**. Un enlace de invitación completa el código automáticamente.
3. Cada persona recibe un asiento libre al entrar y puede tocar otro para cambiarse o dejar el suyo. El anfitrión puede cambiar los mazos, el reparto, las cartas por tanda y de mesa, la revelación de la mesa, las armadas y el punto por barrida. Al iniciar participan quienes estén sentados y conectados. Empieza el asiento con el número más bajo y el turno gira en sentido horario.
4. Quien entra con una partida en curso pasa a la sala de espera. Al terminar recibe un aviso y elige un asiento libre para la siguiente. La sala admite 8 asientos y hasta 16 personas contando las que esperan.
5. Toca una carta de tu mano para ver las acciones legales. Confirma una acción o toca otra carta. Cada armada se ve como una pila con sus propias cartas y, debajo, lo que suma cada unidad. Cada asiento muestra la última jugada de esa persona. Al final despliega el nombre de cada jugador para ver el desglose de sus puntos.
6. El **chat de sala** ocupa el tercer panel inferior, junto a tu mano, y lo usan también quienes esperan. Conserva los últimos 40 mensajes. En el celular queda debajo de la mano y cada mensaje nuevo se anuncia arriba. En la cabecera puedes silenciar los avisos sonoros y alternar entre tema oscuro y claro. Ambas preferencias se guardan en cada dispositivo. En pantallas angostas esas opciones se pliegan en el botón de menú.
7. Los botones de **micrófono** y **cámara** están junto al título del chat y empiezan apagados. Tu cámara se ve en tu asiento. Pasa el cursor sobre una cámara, o tócala, para ampliarla. Los iconos junto a cada nombre indican quién tiene activa cada cosa. El botón de sonido de la cabecera también silencia las voces.
8. Una recarga o desconexión conserva la partida. Para retomarla, vuelve a la URL de la sala en el mismo navegador y dispositivo, sin borrar los datos del sitio. **Salir** durante el juego cancela la partida para todos y devuelve a los demás a la sala, salvo que salga alguien de la sala de espera. En la espera y al finalizar, si el anfitrión se desconecta durante 30 segundos, otro jugador conectado pasa a ser anfitrión.

## Arquitectura

Un único proceso Node.js sirve la web compilada y coordina las partidas. El juego se divide por responsabilidades para poder probar las reglas sin red ni navegador.

```mermaid
flowchart LR
    A[Celular o PC · React] -->|Acción| B[Fastify y Socket.IO]
    B --> C[Gestión de salas]
    C --> D[Motor de reglas]
    D -->|Estado nuevo| C
    C --> E[Archivo privado de la sala]
    C -->|Vista por asiento| A
```

| Componente | Responsabilidad |
| --- | --- |
| [Contratos](./packages/contracts/index.ts) | Tipos de estado interno, vista por jugador, acciones y respuestas. |
| [Motor](./packages/game-engine/index.ts) | Recibe la configuración y una fuente de aleatoriedad para el reparto. Después de barajar, cada jugada legal produce un nuevo estado sin modificar el anterior. |
| [Jugadas](./packages/game-engine/moves.ts) | Un solo generador para mostrar y validar acciones. Comprueba los objetivos, el respaldo, las alternativas a llevar de las secciones 15 y 18 y el compromiso del armador de la sección 19. |
| [Capturas](./packages/game-engine/captures.ts) | Compara soluciones compatibles completas por puntos, espadas y cantidad de cartas. Reconstruye las alternativas empatadas con identificadores físicos. |
| [Puntos](./packages/game-engine/score.ts) | Suma cartas especiales, mayoría absoluta de espadas y máxima cantidad de cartas después de asignar la mesa restante. |
| [Servidor](./apps/server/rooms.ts) | Mantiene la identidad de cada asiento. Verifica el turno y la revisión para rechazar jugadas repetidas. Distribuye manos privadas, cartas visibles y opciones legales. Asigna los asientos y retransmite el chat sin alterar la revisión de la partida. |
| [Guardado](./apps/server/store.ts) | Escribe una instantánea de la sala antes de confirmar cada jugada. Permite recuperar las partidas después de reiniciar un proceso. |
| [HTTPS](./apps/server/secure.ts) | Emite y renueva el certificado propio. Atiende HTTPS y redirige HTTP en un mismo puerto. |
| [Voz y video](./apps/web/media.tsx) | Conecta los navegadores entre sí con WebRTC. El servidor solo retransmite la negociación entre personas de la misma sala y anota quién tiene activo el micrófono o la cámara. Como los navegadores ocultan su dirección tras un nombre `.local` que otros dispositivos no siempre resuelven, el servidor añade la dirección de red local de cada dispositivo para que puedan encontrarse. Si se configura `ICE_SERVERS`, entrega esa lista a cada navegador para conectar entre redes distintas. |
| [Web](./apps/web/main.tsx) | Interfaz responsive en React, Vite y CSS. Solo muestra las opciones que autoriza el servidor. |

### Armar en lugar de llevar

Una carta que puede llevar está obligada a llevar, salvo que se use para armar. Siempre hay que conservar una carta de respaldo.

- **Crear con una suma.** La carta se suma con una o más cartas libres y forma una armada nueva. Con un 10, un 4, un 7 y un As en la mesa, y una Q, un 4, un 6 y una K en la mano, puedes llevar el 4 libre o armar 12 con 4 + 7 + As. Lo que no entra en la suma se queda en la mesa.
- **Extender con una suma.** Igual que crear, pero la unidad se añade a una armada acumulable que ya existe. Con una armada de 12, un 5 y un 7 libres, y un 7 y una Q en la mano, puedes añadir 7 + 5 a la armada.
- **Extender con la carta sola.** Si lo único que la carta puede llevar es una sola armada acumulable de su mismo valor, puedes añadirla como unidad. Con una armada de 14 formada por K y As de valor 1 y dos ases en la mano, puedes llevarla o añadir un As como unidad de 14. El As de la primera unidad sigue valiendo 1. Si la carta también puede llevar otra armada, una carta libre o una suma, esta forma no se aplica.

Lanzar la carta a la mesa nunca es una opción cuando la carta puede llevar.

### Compromiso del armador

El último jugador que creó o extendió una armada es su armador. Mientras conserve una carta de respaldo, en cada turno debe armar de nuevo con cualquier carta o llevar esa armada con su respaldo. No puede lanzar ni llevar otra cosa, y las cartas que no sirven para ninguna de las dos jugadas se muestran atenuadas. Tampoco puede gastar su última carta de respaldo en otra armada. Cada armada indica en la mesa de quién es. El compromiso termina cuando alguien la lleva, o pasa a quien la extienda.

### Límites de esta entrega

- La sala acepta de 1 a 6 mazos, de 0 a 8 cartas base de mesa y tandas de 1 a 8 cartas o reparto completo. El motor admite valores más amplios. Las barridas valen cero puntos salvo que el anfitrión active un punto por cada una. La especificación define el ajuste `SweepScoring` pero no su valor. Se eligió un punto.
- La voz y el video viajan directo entre los navegadores. Sin `ICE_SERVERS` funcionan entre dispositivos de la misma red. Con servidores STUN conectan también entre la mayoría de las redes de casa, y las más restrictivas necesitan un TURN. Cada persona envía su señal a todas las demás, así que con muchas cámaras a la vez sube el consumo de red y de batería. Dos dispositivos con altavoz en la misma habitación pueden acoplarse. Para conectar, cada persona de la sala recibe la dirección de red local de las demás. Se probaron entre Chromium y Firefox en una misma PC con dispositivos simulados, no con teléfonos reales ni con Safari. Si dos dispositivos no logran conectarse, aparece un aviso y se reintenta.
- La clave que recupera el asiento se guarda en el navegador. El servidor guarda su hash y el estado privado completo de la mesa. Usa archivos locales en `~/.friendlycas/rooms` o `~/.friendlycas/rooms-wifi`. Puedes cambiar la ubicación con `FRIENDLYCAS_DATA_DIR`. Las salas sin conexiones caducan a las 24 horas.
- El almacenamiento local es para una instancia. Para operar varias instancias habrá que coordinar escrituras y difundir jugadas entre servidores. PostgreSQL es la evolución propuesta para el almacenamiento compartido.
- Cualquiera que tenga el código de una sala puede entrar a ella. No hay cuentas ni contraseñas, así que al publicar el juego en internet comparte los códigos solo con quien vaya a jugar. El despliegue en Render no se probó en el propio servicio, y la conexión de voz y video entre redes distintas tampoco.
- Las manos grandes se desplazan dentro del área de juego. En mesas con muchas alternativas empatadas puede aumentar el coste de calcular todas las opciones.

## Verificar

```powershell
pnpm check
pnpm test
pnpm exec playwright install chromium
pnpm test:web
```

La instalación de Chromium se requiere una vez si Playwright no lo tiene disponible. Las pruebas web levantan servidores temporales en puertos libres, con sus propias carpetas de datos. Cubren una partida completa, la voz y el video con dispositivos simulados, la recuperación del asiento, la revancha y la elección de la sección 18 con pantalla táctil simulada. El motor y el servidor se verifican con Vitest.

## Recursos

La [baraja mutante](./public/baraja-mutante) usa las ilustraciones de Cíclope y Gambito de la referencia de Stitch. También incluye figuras reversibles, emblemas para los cuatro ases y un dorso azul y dorado adaptado con Image Gen. Los índices y símbolos se dibujan a partir del rango y palo que entrega el servidor. El abanico muestra las mismas cartas que se usan en partida.

Los recursos de la [baraja original](./public/figuras.webp) y el [fieltro](./public/fieltro.webp) se conservan en el proyecto. Las tipografías Radio Canada Big, Red Hat Text y Fira Code se sirven con la aplicación. Los avisos sonoros se sintetizan en el navegador, sin archivos de audio.
