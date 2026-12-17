# Casino Chino Peruano — Especificación Funcional Definitiva v1.4

## Registro de cambios de v1.3 a v1.4

Se añade el compromiso del armador. El último jugador que creó o extendió una armada debe, mientras conserve su respaldo, armar de nuevo o llevar esa armada en cada turno. No puede descartar ni llevar otra cosa, y no puede gastar su última carta de respaldo en otra armada. Se sustituye la regla anterior, según la cual el creador no tenía ninguna obligación. Se actualizan las secciones 8, 16, 19, 27, 28 y 29. Se conservan las versiones 1.0 a 1.3 como referencia histórica.

## Registro de cambios de v1.2 a v1.3

La alternativa a la captura obligatoria se amplía a crear armadas. Aunque la carta seleccionada pueda llevar, el jugador puede sumarla con una o más cartas libres para crear una armada nueva o extender una existente, si conserva respaldo. Descartar la carta sigue prohibido cuando puede llevar. Se actualizan las secciones 8, 15, 18, 27, 28 y 29. Se conservan las versiones 1.0, 1.1 y 1.2 como referencia histórica.

## Registro de cambios de v1.1 a v1.2

Se añade una segunda alternativa a la captura obligatoria. Aunque la carta seleccionada pueda llevar, el jugador puede sumarla con una o más cartas libres para extender una armada existente, si conserva respaldo. Crear una armada nueva o descartar la carta sigue prohibido cuando la carta puede llevar. Se actualizan las secciones 8, 18, 27, 28 y 29. Se conservan las versiones 1.0 y 1.1 como referencia histórica.

## Registro de cambios de v1.0 a v1.1

Se precisa la excepción de la sección 18. Si la única captura disponible para la carta seleccionada es una única armada, el jugador puede elegir entre llevarla y extenderla con una unidad legal si conserva respaldo. Se actualizan las secciones 8, 18, 27, 28 y 29. Se conserva la versión 1.0 como referencia histórica.

**Estado:** Reglas funcionales cerradas para iniciar diseño de arquitectura.  
**Propósito:** Servir como fuente de verdad del juego antes de diseñar el motor, estado, persistencia, interfaz y código.  
**Alcance:** Reglas del juego, configuraciones, validaciones, armadas, captura, reparto, puntuación, empates y casos límite principales.

---

## 1. Objetivo del juego

Casino Chino conserva la mecánica de llevar cartas del Casino, pero invierte el objetivo competitivo:

- Gana quien termine con **la menor cantidad de puntos**.
- Llevar cartas con valor de puntuación es perjudicial.
- Llevar demasiadas cartas también puede ser perjudicial por la regla de **mayor cantidad de cartas**.
- La partida termina cuando se han jugado todas las cartas de todos los mazos configurados.
- Después de asignar las cartas restantes de la mesa, se calcula la puntuación final.
- Si dos o más jugadores empatan con el menor puntaje, existe **victoria compartida**.

---

## 2. Terminología oficial

Para evitar ambigüedades entre las reglas y el software, se usarán estos términos:

- **Game / Partida:** juego completo hasta el cálculo final de puntos.
- **Deal / Reparto:** entrega de cartas a los jugadores.
- **Turn / Turno:** acción de un jugador con una carta de su mano.
- **Loose Card / Carta libre:** carta individual visible en mesa que no pertenece a una armada.
- **Capture / Llevar:** retirar de la mesa cartas o armadas mediante una carta jugada.
- **Build / Armada:** estructura con un `TargetValue` fijo.
- **BuildUnit / Unidad de armada:** grupo individual que por sí mismo equivale al `TargetValue`.
- **Backing Card / Carta de respaldo:** carta que el jugador conserva en su mano y que puede llevar la armada que acaba de crear o extender.
- **Sweep / Barrida:** jugada que deja la mesa completamente vacía.

En la interfaz para jugadores se priorizará el término **llevar** sobre "capturar".

---

## 3. Mazos y jugadores

### 3.1 Cantidad de mazos

La cantidad de mazos es configurable:

```text
DeckCount = 1, 2, 3, ...
```

Cada mazo estándar contiene 52 cartas:

```text
TotalCards = DeckCount × 52
```

Ejemplos:

| Mazos | Cartas |
|---:|---:|
| 1 | 52 |
| 2 | 104 |
| 3 | 156 |
| 4 | 208 |

El uso de varios mazos permite aumentar jugadores, duración y dificultad.

### 3.2 Igualdad de cartas por jugador

Todos los jugadores deben recibir exactamente la misma cantidad total de cartas.

```text
EqualCardsPerPlayer = true
```

Esta regla es obligatoria en la versión 1.4.

Las cartas que impidan un reparto exacto se asignan a la mesa.

---

## 4. Valores de las cartas

El modelo debe distinguir tres conceptos diferentes:

1. **RankValue:** valor de rango de la carta cuando se juega directamente o sirve como respaldo de una armada.
2. **SumValue:** valor usado cuando la carta participa dentro de una suma.
3. **PointValue:** valor de puntuación perjudicial al final de la partida.

### 4.1 RankValue y SumValue

| Carta | RankValue | SumValue |
|---|---:|---:|
| A | 14 | 1 |
| 2 | 2 | 2 |
| 3 | 3 | 3 |
| 4 | 4 | 4 |
| 5 | 5 | 5 |
| 6 | 6 | 6 |
| 7 | 7 | 7 |
| 8 | 8 | 8 |
| 9 | 9 | 9 |
| 10 | 10 | 10 |
| J | 11 | 11 |
| Q | 12 | 12 |
| K | 13 | 13 |

El máximo objetivo permitido es:

```text
MAX_TARGET_VALUE = 14
```

No existen armadas con objetivo superior a 14.

---

## 5. Regla definitiva del As

El As tiene un comportamiento contextual.

### 5.1 As jugado directamente

Cuando un jugador juega un As normalmente para llevar:

```text
TargetValue = 14
```

No se le pregunta si desea usar 1 o 14.

Ejemplos de grupos válidos para un As jugado:

```text
9 + 5 = 14
8 + 6 = 14
7 + 2 + 5 = 14
K + A(1) = 14
```

Un As libre en la mesa también puede ser llevado como carta individual por otro As, porque su `RankValue` es 14.

### 5.2 As dentro de una suma

Cuando el As participa como parte de una suma:

```text
SumValue = 1
```

Ejemplos:

```text
7 + A = 8
2 + 5 + A = 8
Q + A = 13
K + A = 14
A + A = 2
```

### 5.3 As al crear o extender una armada

Cuando un As se utiliza en una operación de armada, el jugador puede declarar explícitamente:

```text
ACE_LOW  = 1
ACE_HIGH = 14
```

La declaración solo es válida si produce una armada legal.

Una vez incorporado el As:

```text
Ace.DeclaredValue = IMMUTABLE
```

Ese valor queda congelado mientras el As permanezca dentro de esa armada.

### 5.4 Ases con valores distintos dentro de la misma armada

Una misma armada puede contener diferentes As con declaraciones distintas.

Ejemplo válido:

```text
BUILD 14

├── [K + A(1)] = 14
└── [A(14)]    = 14
```

El valor declarado pertenece a cada As individual, no al build completo.

---

## 6. Reparto

### 6.1 Modos de reparto

Debe existir:

```text
DealMode
```

con dos opciones:

```text
ALL_AT_ONCE
BATCHED
```

### 6.2 ALL_AT_ONCE

Todas las cartas destinadas a los jugadores se reparten antes del primer turno.

Ejemplo:

```text
52 cartas
4 jugadores
4 cartas de mesa

52 - 4 = 48
48 / 4 = 12
```

Cada jugador recibe 12 cartas.

### 6.3 BATCHED

Las cartas se entregan por tandas.

Valor recomendado:

```text
CardsPerBatch = 4
```

Si la cantidad total por jugador no es múltiplo de `CardsPerBatch`, el último reparto puede contener menos cartas, pero siempre la misma cantidad para todos.

Ejemplo: si cada jugador debe recibir 10 cartas y `CardsPerBatch = 4`:

```text
Deal 1 = 4
Deal 2 = 4
Deal 3 = 2
```

### 6.4 Cartas base de mesa

Valor recomendado:

```text
BaseTableCards = 4
```

### 6.5 Ajuste para reparto exacto

Primero se intenta reservar `BaseTableCards`.

Las cartas adicionales necesarias para conseguir que todos los jugadores reciban la misma cantidad también se reservan para la mesa.

Ejemplo:

```text
104 cartas
6 jugadores
BaseTableCards = 4
```

Después de reservar 4 quedan 100.

```text
100 = 6 × 16 + 4
```

Resultado:

```text
16 cartas por jugador
8 cartas de mesa
```

Las 8 son las 4 base más las 4 sobrantes.

---

## 7. Momento de colocar las cartas de mesa

Configuración:

```text
TableCardsTiming
```

Opciones:

```text
START
END
```

### 7.1 START

Todas las cartas reservadas para mesa se colocan boca arriba antes del primer turno.

### 7.2 END

Las cartas reservadas permanecen fuera de juego hasta la etapa final:

- con `BATCHED`, se revelan inmediatamente después de repartir el **último Deal** y antes de su primer turno;
- con `ALL_AT_ONCE`, se revelan después de entregar todas las manos y antes del primer turno.

Así siempre existe una oportunidad real de jugar sobre esas cartas.

---

## 8. Estructura de un turno

En su turno, el jugador selecciona exactamente una carta de su mano.

Después de seleccionar la carta, se determina la acción legal en este orden:

1. **Llevar**, si la carta puede llevar algo, con las alternativas de las secciones 15 y 18.
2. **Crear o extender una armada**, si la jugada es válida. Es una alternativa a llevar cuando la carta se suma con una o más cartas libres. Con la carta sola solo cabe el caso de la sección 18.
3. **Descartar a la mesa**, solo si la carta no puede llevar y el jugador no crea ni extiende una armada.

Si el jugador es armador de una armada y conserva su respaldo, sus opciones se limitan a armar de nuevo o llevar esa armada, según la sección 19.

Regla central:

> El jugador puede elegir libremente qué carta jugar, pero una vez seleccionada, si esa carta puede llevar cartas o armadas, está obligado a llevar, salvo que cree una armada según la sección 15 o extienda una según la sección 18. Nunca puede descartarla.

Ejemplo:

```text
Mano:
K, A

Mesa:
BUILD 13
```

Es legal jugar `A` y no llevar la armada de 13.

Si se juega `K`, es obligatorio llevar el `BUILD 13`.

---

## 9. Llevar cartas libres

Una carta jugada puede llevar:

- una carta individual con el mismo `RankValue`;
- uno o más grupos de cartas libres cuya suma sea igual al `RankValue` de la carta jugada;
- armadas cuyo `TargetValue` coincida;
- simultáneamente armadas y grupos compatibles.

La carta jugada también pasa al montón de cartas llevadas.

### 9.1 Cartas individuales y sumas

Ejemplo con K:

```text
K = 13
```

Puede llevar:

```text
K
5 + 8
J + 2
Q + A(1)
```

### 9.2 Captura múltiple obligatoria

Si varios grupos válidos no comparten cartas físicas, deben llevarse todos.

No es legal escoger solo uno para evitar cartas perjudiciales.

---

## 10. Combinaciones superpuestas

Dos alternativas son incompatibles cuando reutilizan una o más de las mismas cartas físicas.

Ejemplo:

```text
Carta jugada: 10

Mesa:
A, 4, 5, 9
```

Alternativas:

```text
A + 9 = 10
A + 4 + 5 = 10
```

No pueden utilizarse ambas porque comparten el mismo As.

---

## 11. Selección definitiva entre capturas incompatibles

El motor debe comparar **soluciones completas válidas**, es decir, conjuntos máximos de grupos compatibles que la carta jugada podría llevar.

El orden de prioridad es:

1. **Mayor PointValue total**
2. **Mayor cantidad de espadas**
3. **Mayor cantidad total de cartas**
4. Si persiste un empate exacto: **PLAYER_CHOICE**

Conceptualmente:

```text
CapturePriority = (
    PointValue DESC,
    SpadeCount DESC,
    CardCount DESC
)
```

### 11.1 Ejemplo

Carta jugada:

```text
10
```

Mesa:

```text
A♣, 9♥, 4♠, 5♦
```

Alternativas:

```text
A♣ + 9♥
A♣ + 4♠ + 5♦
```

Ambas contienen el As, por lo que empatan en puntos.

La segunda contiene una espada y la primera no.

Resultado obligatorio:

```text
A♣ + 4♠ + 5♦
```

### 11.2 Empate total

Si las soluciones siguen empatadas después de puntos, espadas y cantidad de cartas:

```text
CaptureTieRule = PLAYER_CHOICE
```

El jugador selecciona una de las soluciones empatadas.

---

## 12. Barrida

Existe una barrida cuando una jugada deja la mesa completamente vacía.

Ejemplo:

```text
Mesa:
3, 4, 7

Jugador juega:
7
```

Lleva:

```text
7
3 + 4
```

y la mesa queda vacía.

En la configuración estándar:

```text
SweepScoring = false
```

La barrida se registra como evento, pero no suma puntos.

---

# ARMADAS / BUILDS

## 13. Configuración de armadas

La existencia de armadas es configurable:

```text
AllowBuilds = true
```

La acumulación de múltiples unidades en una armada también es configurable:

```text
AllowMultipleBuilds = true
```

Comportamiento:

| AllowBuilds | AllowMultipleBuilds | Resultado |
|---|---|---|
| false | — | No existen armadas |
| true | false | Armada de una sola unidad; no puede acumular nuevas unidades |
| true | true | Armada acumulable |

---

## 14. Naturaleza de una armada

Una armada posee:

```text
Build.TargetValue
Build.Units[]
```

Cada `BuildUnit` debe equivaler exactamente al `TargetValue`.

Ejemplo:

```text
BUILD 13

├── [8 + 5] = 13
├── [9 + 4] = 13
├── [J + 2] = 13
└── [K]     = 13
```

Las unidades no se suman entre sí.

---

## 15. Creación de una armada

Una armada se crea jugando una carta de la mano y combinándola con una o más cartas libres de la mesa.

Ejemplo:

```text
Mano:
K, 8

Mesa:
5
```

El jugador juega 8:

```text
8 + 5 = 13
```

y crea:

```text
BUILD 13
└── [8 + 5]
```

La jugada es válida porque conserva un K en la mano.

### Armar en lugar de llevar

Una armada puede crearse aunque la carta jugada pudiera llevar. La carta debe sumarse con una o más cartas libres y el jugador debe conservar respaldo. Las cartas que no entran en la suma permanecen en la mesa, incluidas las que la carta podía llevar.

Ejemplo:

```text
Mano:
Q, 4, 6, K

Mesa:
10, 4, 7, A
```

Si juega el `4` puede llevar el `4` libre. También puede crear:

```text
BUILD 12
└── [4 + 7 + A(1)]
```

Es válido porque conserva `Q` como respaldo 12. El `10` y el `4` libres permanecen en la mesa.

---

## 16. Carta de respaldo obligatoria

Después de crear o extender una armada, el jugador debe conservar en su mano al menos una carta cuyo `RankValue` sea igual al `TargetValue`.

Ejemplos:

```text
BUILD 8  → requiere conservar 8
BUILD 11 → requiere conservar J
BUILD 12 → requiere conservar Q
BUILD 13 → requiere conservar K
BUILD 14 → requiere conservar A
```

La validación se realiza **después** de retirar de la mano la carta utilizada en la acción.

Si no queda respaldo, la acción es inválida.

El respaldo también se conserva en los turnos siguientes. Mientras sea el armador de una armada, el jugador no puede usar su última carta de respaldo para crear o extender otra armada, según la sección 19.

---

## 17. TargetValue fijo

Regla definitiva:

```text
Build.TargetValue = IMMUTABLE
```

Una armada nunca puede:

- subir de valor;
- bajar de valor;
- convertirse a otro TargetValue;
- ser utilizada como una "carta virtual" para formar una suma superior.

Si se crea:

```text
BUILD 8
```

solo puede contener unidades de 8.

Ejemplo válido:

```text
BUILD 8

├── [7 + A(1)]
├── [5 + 3]
├── [6 + 2]
└── [8]
```

Ejemplo inválido:

```text
BUILD 8 + 5 → BUILD 13
```

---

## 18. Extender una armada

Si `AllowMultipleBuilds = true`, un jugador puede añadir una nueva unidad a una armada existente cuando:

1. la unidad nueva equivale exactamente al `TargetValue`;
2. ningún As existente cambia su `DeclaredValue`;
3. cada As nuevo declara 1 o 14 según corresponda;
4. el jugador conserva una carta de respaldo para ese `TargetValue`;
5. si la carta seleccionada puede llevar, la extensión corresponde a uno de los dos casos de la elección entre llevar y extender.

### Elección entre llevar y extender

Si la carta seleccionada puede llevar, el jugador puede extender una armada en lugar de llevar solo en los dos casos siguientes. En ambos se deben cumplir los requisitos 1 a 4.

**Extender con una suma.** La carta seleccionada, sumada a una o más cartas libres, forma una unidad nueva de una armada existente. Es válido aunque la carta pueda llevar cartas libres, sumas u otras armadas. Lo que la carta podía llevar permanece en la mesa.

**Extender con la carta sola.** Cuando la única captura posible de la carta seleccionada es una sola armada, el jugador puede elegir entre llevarla y extenderla. La carta jugada constituye una unidad del valor objetivo y debe quedar otra carta de respaldo del mismo rango. Este caso se aplica a todos los rangos. No se aplica si con la misma carta también se puede llevar otra armada, una carta libre o una suma de cartas libres.

Crear una armada nueva con una suma también es una alternativa a llevar, según la sección 15. Si el jugador no crea ni extiende una armada, se aplica la captura múltiple obligatoria de las secciones 9 a 11 y 21. Descartar la carta queda prohibido siempre que la carta pueda llevar. Si falta respaldo, se debe llevar. Si la acumulación está desactivada no se puede extender, pero sí crear.

### Ejemplo con suma

Mesa:

```text
BUILD 12
└── [3 + 9]

Cartas libres:
5, 7
```

Jugador:

```text
7, Q, 8
```

Si juega el `7` puede llevar el `7` libre. También puede sumarlo con el `5` y obtener:

```text
BUILD 12

├── [3 + 9]
└── [7 + 5]
```

Es válido porque conserva `Q` como respaldo 12. El `7` libre permanece en la mesa.

### Ejemplo con As

Armada existente:

```text
BUILD 14
└── [K + A(1)]
```

Jugador:

```text
A₁, A₂, 8
```

Puede jugar:

```text
A₁ = 14
```

y obtener:

```text
BUILD 14

├── [K + A(1)]
└── [A₁(14)]
```

Es válido porque conserva `A₂` como respaldo 14.

---

## 19. Propiedad de una armada y compromiso del armador

> Una vez creada, la armada pertenece a la **mesa**, no al jugador que la creó.

Cualquier jugador puede:

- llevarla si juega una carta del `TargetValue`;
- extenderla si las reglas lo permiten y conserva respaldo;
- ignorarla jugando otra carta que no esté obligada a llevarla, salvo que sea su armador.

Nadie tiene privilegios sobre una armada. Quien la armó sí tiene una obligación.

### Compromiso del armador

El **armador** de una armada es el último jugador que la creó o la extendió. El sistema lo registra en `Build.OwnerPlayerId`.

Mientras el armador conserve en la mano una carta de respaldo de esa armada, en cada uno de sus turnos debe elegir una de estas dos jugadas:

1. **Armar de nuevo.** Crear o extender una armada con cualquiera de sus cartas, según las secciones 15 a 18.
2. **Llevar su armada** con la carta de respaldo. Se aplica la captura múltiple obligatoria.

No puede descartar una carta. Tampoco puede llevar con una carta que no se lleve una armada suya. Las cartas que no permiten ninguna de las dos jugadas no se pueden jugar en ese turno.

El armador tampoco puede usar su última carta de respaldo para crear o extender otra armada. Así siempre conserva una carta con la que cumplir el compromiso.

El compromiso termina cuando alguien lleva la armada. También termina para él cuando otro jugador la extiende y pasa a ser su armador.

### Ejemplo

Mesa:

```text
BUILD 8, armada por el jugador
└── [A(1) + 7]

Carta libre:
10
```

Mano del armador:

```text
7, 8, 3
```

El `7` y el `3` no forman ninguna armada con el `10`. No se pueden jugar. El jugador debe llevar el `BUILD 8` con su `8`.

Si en la mesa hubiera además un `5`, podría jugar el `3` para armar `3 + 5 = 8` y conservar el `8`.

---

## 20. Llevar una armada

Una armada se lleva con una carta cuyo `RankValue` sea igual al `TargetValue`.

Ejemplos:

| Armada | Carta que la lleva |
|---|---|
| BUILD 8 | 8 |
| BUILD 10 | 10 |
| BUILD 11 | J |
| BUILD 12 | Q |
| BUILD 13 | K |
| BUILD 14 | A |

Cuando se lleva una armada, se llevan todas sus unidades como una estructura atómica.

Las cartas comprometidas dentro de una armada no pueden utilizarse simultáneamente como cartas libres de otra suma.

---

## 21. Varias armadas compatibles en una misma jugada

Si una carta jugada coincide con varias armadas del mismo `TargetValue`, debe llevarlas todas, siempre que sean estructuras distintas.

Ejemplo:

```text
Jugador juega K

Mesa:
BUILD 13 #1
BUILD 13 #2
5 + 8 libres
```

Debe llevar:

```text
BUILD 13 #1
BUILD 13 #2
5 + 8
```

si no existe incompatibilidad física.

Las armadas son atómicas; sus cartas internas no pueden ser reutilizadas por sumas externas.

---

# FINAL DE PARTIDA Y PUNTUACIÓN

## 22. Últimas cartas de la mesa

Cuando se hayan jugado todas las cartas:

> Todas las cartas y armadas restantes en la mesa son asignadas al último jugador que haya llevado cartas.

El estado debe mantener:

```text
lastCapturingPlayerId
```

### Caso límite: nadie llevó cartas

Si excepcionalmente nadie llevó ninguna carta durante toda la partida, las cartas restantes de la mesa se asignan al jugador que realizó el **último turno**.

Esto funciona como fallback determinista del motor.

---

## 23. Puntuación perjudicial

Gana quien tenga menos puntos.

### 23.1 Ases

Cada As llevado:

```text
+1 punto
```

### 23.2 Diez de oro / diamantes

Cada:

```text
10♦
```

vale:

```text
+2 puntos
```

### 23.3 Dos de espadas

Cada:

```text
2♠
```

vale:

```text
+1 punto
```

### 23.4 Mayoría absoluta de espadas

Un jugador obtiene:

```text
+1 punto
```

solo si posee **más de la mitad** de todas las espadas disponibles.

```text
SpadeThreshold = floor(TotalSpades / 2) + 1
```

Ejemplos:

| Mazos | Espadas | Umbral |
|---:|---:|---:|
| 1 | 13 | 7 |
| 2 | 26 | 14 |
| 3 | 39 | 20 |

Si nadie alcanza el umbral:

```text
SpadeMajorityTieRule = NO_SCORE
```

No se asigna el punto aunque alguien tenga más espadas que los demás.

### 23.5 Mayor cantidad de cartas

El jugador o jugadores con la cantidad máxima de cartas llevadas reciben:

```text
+1 punto
```

Si existe empate en la cantidad máxima:

```text
MostCardsTieRule = ALL_TIED_PLAYERS_SCORE
```

Todos los empatados reciben +1.

---

## 24. Puntuación con múltiples mazos

Las cartas especiales se acumulan naturalmente.

Con dos mazos existen:

```text
8 Ases
2 × 10♦
2 × 2♠
26 espadas
```

Cada instancia conserva su puntuación:

```text
cada A   = +1
cada 10♦ = +2
cada 2♠  = +1
```

La regla de espadas continúa usando mayoría absoluta.

---

## 25. Condición de victoria y empate final

Después de asignar las cartas restantes:

1. se cuentan los puntos de cada jugador;
2. se determina el puntaje mínimo;
3. todos los jugadores con ese puntaje mínimo son ganadores.

Si existe empate:

```text
FinalScoreTieRule = SHARED_VICTORY
```

No existe desempate por:

- cartas;
- espadas;
- orden de turno;
- asiento;
- azar;
- quién comenzó.

Ejemplo:

```text
A = 3 puntos
B = 5 puntos
C = 3 puntos
D = 7 puntos
```

Ganadores:

```text
A y C
```

---

# CONFIGURACIÓN

## 26. GameSettings v1.4

Configuraciones previstas:

```text
GameSettings
│
├── PlayerCount
├── DeckCount
│
├── DealMode
│   ├── ALL_AT_ONCE
│   └── BATCHED
│
├── CardsPerBatch
├── BaseTableCards
│
├── TableCardsTiming
│   ├── START
│   └── END
│
├── EqualCardsPerPlayer = true
│
├── AllowBuilds
├── AllowMultipleBuilds
│
└── SweepScoring
```

Configuración estándar recomendada:

```text
DeckCount = 1
BaseTableCards = 4

DealMode = BATCHED
CardsPerBatch = 4

TableCardsTiming = START

EqualCardsPerPlayer = true

AllowBuilds = true
AllowMultipleBuilds = true

SweepScoring = false
```

---

# INVARIANTES DEL MOTOR

## 27. Reglas que nunca deben romperse

El futuro motor debe garantizar siempre:

1. Cada carta física existe en una única ubicación a la vez.
2. Una carta no puede formar parte de dos combinaciones simultáneamente.
3. Las cartas dentro de una armada no son cartas libres.
4. Todos los jugadores reciben la misma cantidad total de cartas.
5. `Build.TargetValue` nunca cambia.
6. `Ace.DeclaredValue` nunca cambia mientras el As esté en una armada.
7. Cada `BuildUnit` equivale exactamente a `Build.TargetValue`.
8. Para crear o extender una armada debe quedar una carta de respaldo válida.
9. Una carta seleccionada que puede llevar está obligada a llevar, salvo que cree o extienda una armada según las secciones 15 y 18. Nunca puede descartarse.
10. Cuando se lleva, se lleva el máximo conjunto compatible de cartas/armadas permitido por la jugada.
11. Los conflictos se resuelven por puntos, luego espadas, luego cantidad de cartas y finalmente elección del jugador.
12. Las cartas restantes al final se asignan antes de calcular la puntuación.
13. Gana el menor puntaje.
14. Un empate final produce victoria compartida.
15. El armador de una armada que conserva su respaldo solo puede armar de nuevo o llevar esa armada, y siempre conserva una carta para llevarla.

---

# FLUJO FUNCIONAL

## 28. Ciclo de una partida

```text
Crear partida
    ↓
Validar settings
    ↓
Crear N mazos
    ↓
Barajar
    ↓
Calcular cartas iguales por jugador
    ↓
Reservar cartas de mesa
    ↓
Repartir según DealMode
    ↓
Revelar mesa según TableCardsTiming
    ↓
Iniciar turnos
    ↓
¿Es armador de una armada y conserva su respaldo?
    └─ Sí → solo puede armar de nuevo o llevar su armada (sección 19)
    ↓
Jugador selecciona una carta
    ↓
¿Puede llevar?
    ├─ Sí, y suma con cartas libres un valor con respaldo → elegir entre llevar, crear una armada o extender una existente (secciones 15 y 18)
    ├─ Sí, solo una armada y extensión legal con la carta sola → elegir entre llevarla y extenderla (sección 18)
    ├─ Sí, en los demás casos → llevar obligatoriamente
    └─ No
        ↓
        ¿puede/quiere crear o extender armada?
        ├─ Sí → validar respaldo y crear/extender
        └─ No → dejar carta libre en mesa
    ↓
Actualizar lastCapturingPlayerId si hubo captura
    ↓
Siguiente jugador
    ↓
Si BATCHED y todos quedaron sin cartas:
repartir siguiente Deal
    ↓
Al llegar al Deal final, revelar cartas END
    ↓
Cuando no quedan cartas por jugar:
asignar mesa restante
    ↓
Calcular puntuación
    ↓
Determinar uno o varios ganadores
```

---

# MATRIZ DE REGLAS DEFINITIVAS

## 29. Resumen ejecutivo

| Área | Regla definitiva |
|---|---|
| Objetivo | Menor cantidad de puntos |
| Mazos | Configurables, 52 cartas cada uno |
| Reparto | Todos reciben igual cantidad |
| Sobrantes | Van a la mesa |
| Reparto completo | Configurable |
| Reparto por tandas | Configurable |
| Mesa | START o END |
| A jugado | Objetivo 14 |
| A en suma | Valor 1 |
| A en armada | Declara 1 o 14 |
| Valor del A en armada | Inmutable |
| J/Q/K | 11/12/13 |
| Captura | Obligatoria después de elegir carta, salvo crear o extender una armada con respaldo (secciones 15 y 18) |
| Captura múltiple | Lleva todo lo compatible |
| Conflicto | Puntos → espadas → cartas |
| Empate de captura | El jugador elige |
| Armadas | Configurables |
| Armadas acumulables | Configurables |
| Respaldo | Obligatorio |
| TargetValue | Fijo e inmutable |
| Propiedad del build | Pertenece a la mesa |
| Compromiso del armador | Mientras conserve respaldo, arma de nuevo o lleva su armada |
| Modificación por otro jugador | Permitida si es legal |
| Elevación de build | Prohibida |
| Barrida | Existe; 0 puntos por defecto |
| Restos de mesa | Último jugador que llevó |
| As | +1 cada uno |
| 10♦ | +2 cada uno |
| 2♠ | +1 cada uno |
| Espadas | +1 por mayoría absoluta |
| Sin mayoría de espadas | Nadie recibe punto |
| Más cartas | +1 al máximo |
| Empate en más cartas | Todos los líderes +1 |
| Empate final | Victoria compartida |

---

# PUNTOS DE ENTRADA PARA ARQUITECTURA

## 30. Próxima fase

Con estas reglas cerradas, la arquitectura debe poder modelar como mínimo:

```text
Game
GameSettings
Player
Card
Deck
Hand
TableState
LooseCard
Build
BuildUnit
Turn
Deal
CaptureOption
CaptureSolution
ScoreBreakdown
GameResult
```

La arquitectura deberá separar claramente:

1. **estado del juego**;
2. **motor de reglas y validación**;
3. **generador de jugadas legales**;
4. **resolución de capturas**;
5. **motor de puntuación**;
6. **persistencia**;
7. **interfaz de usuario**;
8. **multijugador/red**, si se implementa.

Esta especificación debe mantenerse independiente de tecnología, lenguaje o framework. La arquitectura y el código deben adaptarse a estas reglas, no al revés.

---

## 31. Estado del documento

**Casino Chino Peruano — Especificación Funcional v1.4: CERRADA PARA DISEÑO DE ARQUITECTURA.**

Cualquier modificación futura a una regla deberá incrementar la versión del documento y registrar el cambio antes de modificar el motor del juego.
