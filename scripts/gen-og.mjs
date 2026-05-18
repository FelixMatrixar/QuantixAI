import sharp from 'sharp'
import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')

const svg = readFileSync(resolve(root, 'apps/web/public/og-image.svg'))

await sharp(svg)
  .resize(1200, 630)
  .png()
  .toFile(resolve(root, 'apps/web/public/og-image.png'))

console.log('og-image.png generated')
