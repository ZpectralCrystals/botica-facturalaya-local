# Catálogo UBIGEO

`ubigeo.json` contiene una instantánea jerárquica plana de 25 departamentos, 196 provincias y 1 892 distritos. La lista de referencia está publicada como UBIGEO Perú 2026 bajo CC0 en [RitchieRD/ubigeos-peru-data](https://github.com/RitchieRD/ubigeos-peru-data); la fuente institucional de definición y descargas es el conjunto de [Ubigeos del INEI en Datos Abiertos](https://www.datosabiertos.gob.pe/dataset/ubigeos-c%C3%B3digos-de-ubicaci%C3%B3n-geogr%C3%A1fica-instituto-nacional-de-estad%C3%ADstica-e-inform%C3%A1tica-inei).

La aplicación carga este archivo localmente, valida el código elegido en el servidor y conserva un campo manual para datos históricos o distritos que aún no estén en esta instantánea. Al actualizarlo, valida conteos, códigos únicos y relaciones de departamento/provincia antes de reemplazar el archivo.
