# FacturalaYa local

Aplicación local de ventas e inventario, construida con Next.js, React y SQLite.

## Iniciar

Sigue [COMO-LEVANTAR.md](COMO-LEVANTAR.md) para instalar dependencias, iniciar la aplicación, crear la cuenta local y respaldar los datos.

Para conocer los pasos y dependencias que faltan antes de declarar el clon listo para operar, consulta [Cierre funcional](docs/CIERRE-FUNCIONAL.md).

El [informe de auditoría](docs/INFORME-AUDITORIA-COMPLETA-2026-12-13.md) reúne diagnóstico, diagramas y dependencias externas. La [guía de pruebas](docs/PRUEBAS-FUNCIONALES.md) permite repetir los recorridos automáticos sin modificar la base operativa.

Por pedido del usuario, SUNAT/SIRE, WhatsApp y bancos/billeteras externas quedan [solo mapeados](docs/MAPA-INTEGRACIONES-EXCLUIDAS.md), fuera del cierre local. Los pagos y registros manuales se conservan. El [plan de continuidad](docs/CONTINUIDAD.md) indica qué flujo local verificar después; todavía no se certificó equivalencia 1:1.

## Módulos disponibles

- Inicio, administración, productos, lotes, movimientos, clientes, punto de venta y comprobantes locales.
- Compras y cuentas por pagar, caja chica, divisas, CRM, restaurante, hotel, taller, guías y catálogos.
- Reportes operativos, libros de consulta, SIRE local, resúmenes diarios y notas de ajuste.
- Algunas pantallas requieren conexiones externas que aún no están configuradas. Revisa [flujos, módulos y límites](docs/FLUJOS-MODULOS.md).
- La arquitectura, persistencia, seguridad y puntos de extensión se describen en [ARQUITECTURA.md](docs/ARQUITECTURA.md).

Los documentos se guardan localmente. La aplicación no envía comprobantes a SUNAT.

## Comandos

```bash
npm run dev       # Desarrollo en http://127.0.0.1:3000
npm run build     # Compilar para producción
npm run start     # Iniciar la versión compilada
npm run lint      # Revisar estilo y errores comunes
npm run typecheck # Revisar tipos TypeScript
npm run check     # Ejecutar lint, tipos y compilación
npm test          # Pruebas backend con bases temporales
npm run test:http # Recorridos HTTP aislados; requiere build actualizado
npm run acceptance:ui # Servidor UI desechable con fixtures; expira en 60 minutos
npm run admin:reset-password # Restablecer la clave local desde una terminal
```

La base de datos se crea en `.data/botica.sqlite` al iniciar por primera vez.
