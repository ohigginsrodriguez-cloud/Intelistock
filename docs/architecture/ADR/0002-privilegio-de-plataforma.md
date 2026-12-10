# ADR 0002: Privilegio de plataforma independiente

Estado: aceptada (2026-12-09).

**Contexto.** El acceso global se derivaba de cualquier membresía
`superadministrador`, que `provision_business.py` creaba para cada dueño (P0).
**Decisión.** `usuarios.es_admin_plataforma` es la única fuente; roles de negocio
`usuario`/`administrador`; una sola política (`exigir_admin_plataforma`); cambios
solo por CLI auditado; migración conservadora con revisión obligatoria.
**Alternativas.** Tabla de roles de plataforma (innecesaria con un solo rol);
endpoint web para conceder (amplía la superficie de ataque).
**Consecuencias.** Un rol de negocio no puede escalar a global. La plataforma no
ve datos operativos de los negocios; operar un negocio exige membresía.
