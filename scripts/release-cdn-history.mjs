import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { releaseContract } from './release-contract.mjs'

function validReleaseTag(tag) {
  const contract = typeof tag === 'string' ? releaseContract(tag) : null
  return contract !== null && tag === 'v' + contract.version
}

/** The repository variable opts out exact release tags; all others keep the existing lifecycle. */
export function keepsCdnHistory(tag, configuredTags = '') {
  if (!validReleaseTag(tag)) throw new Error('Current Git tag is not a release tag')
  const value = configuredTags.trim()
  if (!value) return false
  const tags = value.split(',').map(entry => entry.trim())
  for (const entry of tags) {
    if (!validReleaseTag(entry) || entry.includes(' ')) throw new Error('Invalid retained-history tag in NEWSNOOK_R2_KEEP_HISTORY_TAGS')
  }
  return tags.includes(tag)
}

function releaseFileName(name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9._-]+$/.test(name) || name === '.' || name === '..') {
    throw new Error('Invalid published file name')
  }
  return name
}

export function verifyReleaseCdnObjects({ prefix, apks, deltaIndex, contents, keepHistory }) {
  if (!/^newsnook\/(?:stable|beta)\/$/.test(prefix)) throw new Error('Invalid release channel prefix')
  if (typeof keepHistory !== 'boolean') throw new Error('Missing CDN history policy')
  if (!Array.isArray(apks) || apks.length !== 6) throw new Error('Expected the cloud and five local APKs')
  if (!deltaIndex || typeof deltaIndex !== 'object' || Array.isArray(deltaIndex)) throw new Error('Invalid release delta index')
  const deltas = Object.values(deltaIndex).flatMap(entries => {
    if (!Array.isArray(entries)) throw new Error('Invalid release delta group')
    return entries.map(entry => 'deltas/' + releaseFileName(entry?.fileName))
  })
  const required = new Set([...apks.map(releaseFileName), 'latest.json', 'latest-cloud.apk', 'latest-local.apk', ...deltas].map(name => prefix + name))
  if (required.size !== 9 + deltas.length) throw new Error('Duplicate required CDN object')
  if (!Array.isArray(contents)) throw new Error('Missing CDN object listing')
  const actual = new Set()
  for (const entry of contents) {
    if (typeof entry?.Key !== 'string' || !entry.Key.startsWith(prefix)) throw new Error('CDN object outside release channel')
    if (actual.has(entry.Key)) throw new Error('Duplicate CDN object in listing')
    actual.add(entry.Key)
  }
  const missing = [...required].filter(key => !actual.has(key))
  if (missing.length) throw new Error('Missing CDN objects: ' + missing.join(', '))
  const extras = [...actual].filter(key => !required.has(key))
  if (!keepHistory && extras.length) throw new Error('Unexpected CDN objects: ' + extras.join(', '))
  return { required: required.size, retainedHistory: extras.length }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [operation, ...args] = process.argv.slice(2)
  try {
    if (operation === 'keep' && args.length === 1) {
      console.log(String(keepsCdnHistory(args[0], process.env.NEWSNOOK_R2_KEEP_HISTORY_TAGS)))
    } else if (operation === 'verify' && args.length === 10) {
      const [mode, listingFile, indexFile, prefix, ...apks] = args
      if (mode !== 'true' && mode !== 'false') throw new Error('Missing CDN history policy')
      const { Contents: contents } = JSON.parse(readFileSync(listingFile, 'utf8'))
      const deltaIndex = JSON.parse(readFileSync(indexFile, 'utf8'))
      const result = verifyReleaseCdnObjects({ prefix, apks, deltaIndex, contents, keepHistory: mode === 'true' })
      console.log(JSON.stringify(result))
    } else {
      throw new Error('Expected keep <tag> or verify <mode> <listing> <index> <prefix> <six APK names>')
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
