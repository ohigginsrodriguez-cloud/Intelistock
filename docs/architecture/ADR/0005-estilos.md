# ADR 0005: CSS con tokens en lugar de Tailwind/shadcn

Estado: aceptada (2026-12-09).

**Contexto.** 22 hojas en dos capas de sobrescritura.
**Decisión.** Reescribir en cuatro hojas (tokens, base, componentes, layout) con
variables semánticas claro/oscuro y componentes React propios accesibles.
**Alternativas.** Tailwind + shadcn/Radix: base sólida, pero migración más
grande, nueva cadena de herramientas y dos sistemas conviviendo durante la
transición.
**Consecuencias.** Un solo sistema, sin dependencias de estilo; el equipo
mantiene los componentes accesibles (diálogo, menú, combobox) con pruebas.
