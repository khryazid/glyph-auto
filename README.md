# Glyph Auto — Gestión Integral para Concesionarios

Plataforma modular pensada para usarse sin capacitación previa, con lenguaje claro del concesionario, cero fricción operativa y vistas adaptadas para **celular**, **tablet** y **computadora de escritorio**.

## Vistas y Áreas por Cargo (`Ver como:`)

El selector superior **Ver como:** permite probar cada perfil operativo en tiempo real:
1. **Dueño / Dirección:** Resumen del día, ganancia neta real, dinero en patio, aprobaciones de descuentos e historial de movimientos.
2. **Gerente Comercial:** Precios, topes de descuento, seguimiento de clientes y resultados del equipo.
3. **Vendedor:** Sus propios clientes interesados, vehículos disponibles y cotizador en vivo (costos internos ocultos).
4. **Administración y Cobranzas:** Pagos en dólares y moneda local con tasa guardada al cobro, cuotas vencidas, gastos y comisiones.
5. **Patio y Taller:** Registro por serial de carrocería (VIN), revisión de taller de 5 puntos y gastos de preparación.
6. **Trámites y Entregas:** Carpeta de documentos legales y entrega final únicamente cuando Pago, Taller y Trámites están completos.

## Estructura del Código (`src/`)

- `src/lib/dms/types.ts`, `money.ts`, `rbac.ts`, `rules.ts`, `repository.ts`, `service.ts`, `seeds.ts`, `statusStyles.ts`: Lógica del negocio desacoplada, cálculos exactos con `decimal.js`, reglas anti-doble venta / serial único y semáforo visual uniforme.
- `src/components/SlideOverDrawer.tsx`, `NativeDialog.tsx`: Paneles laterales deslizables en PC/tablet y hojas inferiores táctiles en celular.
- `src/components/dms/`: `DmsShell`, `DmsApp`, `DashboardView`, `InventoryView`, `CrmView`, `QuoterView`, `FinanceView`, `DeliveryGateView`, `AuditView`, `VehicleIllustration`.

## Ejecución local

```bash
npm install
npm run dev
```

Abre `http://localhost:3005`.
