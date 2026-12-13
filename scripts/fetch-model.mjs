// Downloads the Paradee-8M voice (Apache-2.0) into public/, so the app serves
// it itself and visitors' browsers never depend on a third-party model host.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net'

setDefaultAutoSelectFamilyAttemptTimeout(3000)
const FROM = 'https://huggingface.co/sahilmahendrakar/Paradee-8M-v1.3/resolve/b569f5efb789af5ba643a44af348427242ceb784/'
const TO = new URL('../public/models/paradee13/', import.meta.url)
const FILES = [
  ['config.json', 'config.json'],
  ['onnx/paradee_int8.onnx', 'paradee_int8.onnx', 'f68ed87562d040693dd0dd34e99c11b35ca24294e2149b840503bd1f25a2199f'],
  ['LICENSE', 'LICENSE.txt'],
]

const matches = (data, sha) => !sha || createHash('sha256').update(data).digest('hex') === sha

await mkdir(TO, { recursive: true })
for (const [remote, local, sha] of FILES) {
  const have = await readFile(new URL(local, TO)).catch(() => null)
  if (have && matches(have, sha)) continue
  console.log(`Fetching ${remote}…`)
  const res = await fetch(FROM + remote)
  if (!res.ok) throw new Error(`${remote}: HTTP ${res.status}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (!matches(data, sha)) throw new Error(`${remote} does not match its published checksum`)
  await writeFile(new URL(local, TO), data)
}
console.log('Voice model ready.')
