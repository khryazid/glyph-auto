# Glyph Auto — Sistema Operativo para Concesionarios (Autos y Motos)

Plataforma **"Anti-Odoo"** de 5 pantallas claras para concesionarios e importadoras en Venezuela/Colombia:
1. **Patio y Costo Real por Unidad** (`Compra + Repuestos + Latonería + Mecánica + Gestoría`)
2. **Ventas, Cuotas y Parte de Pago** (cierre en 3 minutos con `decimal.js`, tasa BCV/COP, checklist documental y abonos)
3. **Taller y Repuestos por VIN** (citas externas + alistamiento interno imputado al costo del vehículo + cotizador por VIN)
4. **Caja y Utilidad Neta Real** (rentabilidad por unidad vendida, flujo multimoneda y cierre imprimible PDF)
5. **Configuración, Enlaces Demo y Respaldos JSON**

## Ejecución local (Modo Demo)

```bash
npm install
npm run dev
```

Abre `http://localhost:3005` o personaliza la demo al instante por URL:
- `http://localhost:3005/?modo=autos&cliente=AutoMotors%20Los%20Andes`
- `http://localhost:3005/?modo=motos&cliente=MotoAndes%20Express`

## Conexión a Supabase en Producción (al cerrar cliente real)

1. Crea un proyecto Supabase dedicado para el cliente.
2. Ejecuta la migración [`supabase/migrations/0001_initial_glyph_auto.sql`](supabase/migrations/0001_initial_glyph_auto.sql).
3. Configura en `.env.local` (o Vercel):
   - `NEXT_PUBLIC_AUTO_DEMO_MODE=0`
   - `NEXT_PUBLIC_SUPABASE_URL=...`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY=...`
4. Crea el primer usuario en Supabase Auth para habilitar `/login` privado y ejecutar `public.bootstrap_dealership(...)`.
