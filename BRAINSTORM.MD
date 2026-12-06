# Battle Royale Roguelike tipo Surviv.io

## Descripción General

- Battle royale tipo top down (Como el bullet echo / surviv.io)

- Recrea un Surviv.io con power ups y que sea rogue like. Que pueda haber npcs de bichos que te vayan persiguiendo, y que si los matas te podrian soltar un powerup (de ahi el elemento roguelike) . Los NPCs iran subiendo de nivel segun avanza la zona / progresa la partida.

- Vas a empezar con una pistolita y palo melee que no hacen nada. Hay cofres o cajas que puedes romper para conseguir armas/recursos (pero NO powerups). Las armas tendran tiers/calidades diferentes con diferentes colores, cuando mayor tier mejores atributos y mayor daño, pero tambien menos facil encontrarlos. Estos son los colores
  1. Gris (común)
  2. Verde (raro)
  3. Azul (muy raro)
  4. Morado (épico)
  5. Dorado (legendario)

- Habra una zona tipica de battle royales que se ira encogiendo cada X minutos (se encogera lentamente tambien, no de inmediato), y que hara daño cuando estes dentro, cuanto mas avanzada la partida mas daño hara.

- Los powerups pueden ser variados, consistiendo desde modificaciones de atributos del arma o del personaje, hasta poderes/habilidades pasivas/activas. Las activas tendran su propio slot solo puedes tener uno en cada momento. Pero siempre procura que sea justo y escalando con la dificultad de los NPCs derrotados

## Sistema de habilidades

El juego tendrá un sistema de habilidades dividido en habilidades activas y habilidades pasivas. Las habilidades deben estar diseñadas para favorecer el movimiento rápido, el combate vertical, la movilidad, la supervivencia y el juego estratégico.

### HABILIDADES ACTIVAS

1. Teletransporte
El jugador puede teletransportarse instantáneamente hacia una posición seleccionada dentro de un rango limitado. Debe existir un breve efecto visual antes y después del teletransporte. Tiene un tiempo de reutilización para evitar que pueda utilizarse constantemente.

2. Invisibilidad
El jugador se vuelve invisible temporalmente durante varios segundos. Los enemigos no pueden verlo normalmente mientras está activa, aunque pueden existir efectos o señales que permitan detectar que hay un jugador invisible cerca. Al atacar, la invisibilidad termina inmediatamente. Tiene cooldown.

3. Curación
El jugador activa una habilidad que recupera progresivamente una cantidad determinada de salud durante unos segundos. La curación debe poder interrumpirse si el jugador recibe daño o realiza determinadas acciones. Tiene cooldown.

4. Escudo temporal
El jugador genera un escudo protector durante un periodo corto de tiempo. El escudo reduce o bloquea el daño recibido mientras está activo. Debe tener una duración limitada y un cooldown considerable.

5. Onda expansiva
El jugador libera una poderosa onda de energía alrededor de sí mismo que empuja violentamente a los enemigos cercanos. También puede utilizarse para impulsar al propio jugador y conseguir movilidad vertical u horizontal. Tiene cooldown.

6. Salto de impacto
El jugador realiza un impulso vertical extremadamente potente y puede alcanzar una gran altura. Al aterrizar, genera un impacto que causa daño y/o empuja a los enemigos cercanos. La habilidad debe favorecer el combate vertical y el reposicionamiento rápido.

7. Barrera
El jugador despliega instantáneamente una barrera física o energética delante de él. La barrera bloquea temporalmente los disparos y proporciona cobertura. Tiene una duración limitada y puede ser destruida por suficiente daño enemigo.

8. Mina
El jugador coloca una mina en el suelo. La mina permanece oculta o parcialmente camuflada hasta detectar a un enemigo cercano. Cuando se activa, persigue brevemente al objetivo o explota en su posición, causando daño y/o efectos de desplazamiento. Tiene un número limitado de cargas y cooldown.

9. Esfera de movilidad
El jugador se transforma temporalmente en una esfera energética que puede desplazarse rápidamente, rebotar contra superficies y realizar saltos de gran altura. Mientras está transformado, el jugador tiene movilidad elevada pero capacidades ofensivas limitadas. La transformación termina después de un tiempo determinado o al volver a activarla.

10. Plataforma
El jugador genera una plataforma flotante temporal en la posición seleccionada. Puede utilizarse para ganar altura, escapar, alcanzar lugares elevados o crear posiciones estratégicas durante el combate. La plataforma desaparece después de unos segundos.

### HABILIDADES PASIVAS

1. Regeneración de escudo
Después de permanecer unos segundos sin recibir daño, el escudo del jugador comienza a regenerarse automáticamente hasta alcanzar su máximo.

2. Velocidad aumentada
El jugador obtiene un aumento permanente o temporal de su velocidad de movimiento. El efecto puede combinarse con habilidades de movilidad para crear desplazamientos extremadamente rápidos.

3. Recuperación rápida
Reduce el tiempo necesario para recuperarse después de recibir daño, caer desde una gran altura o realizar determinadas acciones de movimiento.

4. Reducción de cooldown
Reduce ligeramente los tiempos de reutilización de las habilidades activas. La reducción debe estar equilibrada para evitar que las habilidades puedan utilizarse continuamente.

5. Salto mejorado
Aumenta la altura y/o distancia de los saltos del jugador. También puede reducir parcialmente la penalización por movimiento durante el combate.

6. Recarga rápida
Reduce el tiempo necesario para recargar las armas del jugador, proporcionando una ventaja durante enfrentamientos prolongados.

7. Detección cercana
El jugador recibe una señal visual o sonora cuando existe un enemigo dentro de un radio determinado. La habilidad no revela permanentemente la posición exacta del enemigo, sino que proporciona información limitada para favorecer la exploración y la anticipación.

8. Resistencia
Reduce ligeramente determinados tipos de daño o efectos de desplazamiento recibidos. Debe proporcionar una ventaja defensiva moderada sin hacer al jugador excesivamente resistente.

### REGLAS GENERALES

Las habilidades activas deben tener cooldowns, animaciones, efectos visuales y sonidos propios. Las habilidades pasivas deben funcionar automáticamente y proporcionar ventajas moderadas.

El sistema debe estar equilibrado para que ninguna habilidad sea obligatoria. Las habilidades de movilidad deben favorecer el movimiento rápido y vertical, mientras que las habilidades defensivas y ofensivas deben permitir diferentes estilos de juego.

Los jugadores deben poder combinar habilidades de forma estratégica. Por ejemplo, utilizar una onda expansiva para ganar altura, activar el teletransporte para reposicionarse, desplegar una barrera para protegerse o utilizar la invisibilidad para escapar de un enfrentamiento.

Todas las habilidades deben sentirse rápidas, fluidas y satisfactorias, con efectos visuales futuristas y una respuesta inmediata al pulsar el botón correspondiente.