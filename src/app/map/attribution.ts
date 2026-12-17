// Credits for the Esri layers, shared by the 2D and 3D maps. Kept separate from map3d.ts so the
// 2D map can use them without pulling MapLibre into the initial bundle.
const ESRI = 'Powered by <a href="https://www.esri.com/">Esri</a>';
const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende';

export const ESRI_IMAGERY_ATTRIBUTION = `${ESRI} | Quellen: Esri, Maxar, Earthstar Geographics, GIS User Community`;
export const ESRI_REFERENCE_ATTRIBUTION = `${ESRI} | Esri, HERE, Garmin, ${OSM}`;
