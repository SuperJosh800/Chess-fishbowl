// Copies the Stockfish WebAssembly build into public/ so the browser can load it as a Web Worker.
import { cpSync, mkdirSync } from 'node:fs'

const files = ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']
mkdirSync('public/stockfish', { recursive: true })
for (const file of files) cpSync(`node_modules/stockfish/bin/${file}`, `public/stockfish/${file}`)
