/// <reference types="vite/client" />

/** A pasta (relativa ao site) onde o build publica o Pyodide: `assets/pyodide-<versão>`. */
declare const __PYODIDE_ASSETS__: string;
/** O tamanho, em bytes gzip, do que o Pyodide baixa na primeira vez (calculado no build). */
declare const __PYODIDE_GZIP_BYTES__: number;
