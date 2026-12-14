# Glyph Auto — Sistema Administrativo DMS + CRM para Concesionarios

Plataforma modular B2B enfocada en cero fricción, trazabilidad y eliminación de errores humanos mediante reglas de negocio estrictas en dominio, persistencia desacoplada (`localStorage` en Fase 1, PostgreSQL / Supabase en Fase 2) y control de acceso por rol (RBAC).

## Arquitectura (`src/`)

- `src/lib/dms/types.ts`: Entidades, máquina de 6 estados de vehículo (`En Tránsito` → `En Alistamiento (PDI)` → `Disponible` → `Reservado` → `Vendido (En Trámite)` → `Entregado`) y perfiles de los 6 roles RBAC.
- `src/lib/dms/money.ts`: Cálculos exactos con `decimal.js`, conversión multimoneda USD / moneda local (`Bs`) y cuota de financiamiento.
- `src/lib/dms/rbac.ts`: Guards por rol y proyección de inventario (`projectVehicleForRole`) que oculta costos de adquisición y márgenes a Asesores de Ventas y Patio/PDI.
- `src/lib/dms/rules.ts`: Validaciones anti-error humano (anti-doble venta en `Reservado`, unicidad de VIN, motivo obligatorio en `Perdido`, tasa congelada en pagos locales y evaluación de la Compuerta de Entrega de 3 barreras).
- `src/lib/dms/repository.ts` y `src/lib/dms/service.ts`: Repositorio reactivo (`useSyncExternalStore`) y servicios transaccionales que registran eventos en la bitácora inmutable.
- `src/lib/dms/seeds.ts`: Dataset semilla con concesionario de demostración **AutoMotors Los Andes**, 12 vehículos de marcas genéricas (`Andina`, `Terra`, `Veloce`, `Nordic`, `Cima`, `Solaris`), 10 leads en embudo CRM, 3 financiamientos activos, 2 solicitudes de descuento pendientes y 1 entrega a 1 check legal de desbloquearse.
- `src/components/dms/`: Vistas modulares (`DashboardView`, `InventoryView`, `CrmView`, `QuoterView`, `FinanceView`, `DeliveryGateView`, `AuditView`, `DmsShell`, `DmsApp`).

## Roles (Demo Switcher en Vivo)

1. **Dueño / Director General**
2. **Gerente Comercial / Operaciones**
3. **Asesor de Ventas**
4. **Administración, Finanzas y Cobranzas**
5. **Logística / Patio y Taller PDI**
6. **Gestoría / Trámites Legales y Entregas**

## Ejecución local

```bash
npm install
npm run dev
```

Abre `http://localhost:3005`.

## Preparación para Producción (Supabase Fase 2)

1. Ejecuta [`supabase/migrations/0001_initial_glyph_auto.sql`](supabase/migrations/0001_initial_glyph_auto.sql) en tu proyecto Supabase.
2. Configura `NEXT_PUBLIC_AUTO_DEMO_MODE=0`, `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
3. Crea el primer usuario en Supabase Auth y ejecuta `public.bootstrap_dealership(...)`.
