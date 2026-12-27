/** Local static assets only. Archive paths are identifiers, never disk paths. */
export interface ModPack {
  namespace: string
  source: string
  definitions: Record<string, unknown>
  models: Record<string, unknown>
  textures: Record<string, Blob>
  bytes: number
}
export type ModSummary = Pick<ModPack, 'namespace' | 'source' | 'bytes'> & {count: number}
const forbidden = new Set(['__proto__', 'prototype', 'constructor'])
const text = new TextDecoder('utf-8', {fatal:true})
const assetPath = /^assets\/([a-z0-9_-][a-z0-9_.-]{0,63})\/(blockstates|models|textures)\/([a-z0-9_./-]+)\.(png|json)$/
export function parseModAssets(source: string, data: ArrayBuffer): ModPack[] {
  const view = new DataView(data), packs = new Map<string, ModPack>()
  let pixels = 0
  for (let pos=0; pos<data.byteLength;) {
    if (pos + 6 > data.byteLength) throw new Error('Truncated asset header')
    const nameLength = view.getUint16(pos,true), size = view.getUint32(pos+2,true)
    pos += 6
    if (pos + nameLength + size > data.byteLength) throw new Error('Truncated asset')
    const path = text.decode(new Uint8Array(data, pos, nameLength))
    pos += nameLength
    const start = pos
    pos += size
    const match = path.match(assetPath)
    if (!match || path.split('/').some(part => part.startsWith('.') || forbidden.has(part))) continue
    const [,namespace,kind,id,ext] = match
    if (namespace === 'minecraft' || forbidden.has(id) || id.split('/').some(p=>!p || forbidden.has(p))) continue
    if (!packs.has(namespace)) packs.set(namespace, {namespace, source, definitions:{}, models:{}, textures:{}, bytes:0})
    const pack = packs.get(namespace)!
    pack.bytes += size
    if (kind === 'textures' && ext === 'png') {
      if (size < 33 || view.getUint32(start)!==0x89504e47 || view.getUint32(start+4)!==0x0d0a1a0a || view.getUint32(start+12)!==0x49484452) throw new Error('Invalid PNG: '+id)
      const w = view.getUint32(start+16), h = view.getUint32(start+20)
      pixels += w*h
      if (!w || !h || w>1024 || h>8192 || pixels > 32*1024*1024) throw new Error('PNG size limit: '+id)
      pack.textures[id] = new Blob([data.slice(start,pos)], {type:'image/png'})
    } else if (kind !== 'textures' && ext === 'json') {
      const json = JSON.parse(text.decode(new Uint8Array(data,start,size)), (key,v) => forbidden.has(key) ? undefined : v)
      if (!json || typeof json !== 'object' || Array.isArray(json)) continue
      if (kind === 'blockstates') {
        if (json.variants || Array.isArray(json.multipart)) pack.definitions[id] = json
      } else if (json.parent || Array.isArray(json.elements)) {
        if (json.parent !== undefined && typeof json.parent !== 'string') throw new Error('Invalid parent: '+id)
        if (json.elements !== undefined && (!Array.isArray(json.elements) || json.elements.length > 2048)) throw new Error('Model size limit: '+id)
        if (json.textures !== undefined && (!json.textures || typeof json.textures !== 'object' || Array.isArray(json.textures))) throw new Error('Invalid textures: '+id)
        pack.models[id] = json
      }
    }
  }
  const valid = [...packs.values()].filter(p => Object.keys(p.definitions).length)
  if (!valid.length) throw new Error('No static blockstates')
  for (const pack of valid) validateModels(pack)
  return valid
}

// Validate inherited references before deepslate follows them recursively.
// Cross-mod parent chains cannot be validated in isolation; only allow local
// and vanilla parents. Missing optional models use the renderer fallback.
function validateModels(pack: ModPack) {
  type Model = {parent?: string; textures?: Record<string,string>}
  const models = pack.models as Record<string, Model>
  for (const [id, model] of Object.entries(models)) {
    let current:Model|undefined = model
    const chain:Model[] = []
    while (current) {
      if (chain.length >= 32 || chain.includes(current)) throw new Error('Invalid model chain: '+id)
      chain.push(current)
      const parent:string|undefined = current.parent
      if (!parent || !parent.includes(':') || parent.startsWith('minecraft:')) break
      if (!parent.startsWith(pack.namespace+':')) {delete current.parent; break}
      current = models[parent.slice(pack.namespace.length+1)]
    }
    const textures:Record<string,string> = Object.assign(Object.create(null), ...chain.reverse().map(item=>item.textures))
    validateTextureLinks(textures, id)
  }
}

export function validateTextureLinks(textures: Record<string,string> = {}, id:string) {
  for (let ref of Object.values(textures)) {
    for (let depth=0; ; depth++) {
      if (typeof ref !== 'string') throw new Error('Invalid texture: '+id)
      if (!ref.startsWith('#')) break
      const key = ref.slice(1)
      if (depth > 32 || forbidden.has(key)) throw new Error('Invalid texture chain: '+id)
      ref = Object.prototype.hasOwnProperty.call(textures,key) ? textures[key] : ''
    }
  }
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve,reject) => {
    const req = indexedDB.open('mcs-block-assets',1)
    req.onupgradeneeded = () => {
      for (const name of ['packs','summaries']) req.result.createObjectStore(name,{keyPath:'namespace'})
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
export async function localPacks():Promise<ModSummary[]> {
  if (typeof indexedDB === 'undefined') return []
  const db = await open()
  try {
    return await new Promise<ModSummary[]>((resolve,reject) => {
      const req = db.transaction('summaries').objectStore('summaries').getAll()
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally { db.close() }
}
export async function readPack(namespace:string):Promise<ModPack | undefined> {
  const db = await open()
  try {
    return await new Promise<ModPack|undefined>((resolve,reject) => {
      const req = db.transaction('packs').objectStore('packs').get(namespace)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally {db.close()}
}

/** One transaction, including the lightweight index used by Settings. */
export async function changePacks(changes: ModPack[] | string) {
  const db = await open()
  try {
    await new Promise<void>((resolve,reject) => {
      const tx = db.transaction(['summaries','packs'],'readwrite')
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('Resource import cancelled'))
      const summaries = tx.objectStore('summaries'), packs = tx.objectStore('packs')
      if (typeof changes === 'string') {
        packs.delete(changes); summaries.delete(changes)
      } else {
        for (const pack of changes) {
          packs.put(pack)
          summaries.put({namespace:pack.namespace, source:pack.source, bytes:pack.bytes, count:Object.keys(pack.definitions).length})
        }
      }
    })
  } finally {db.close()}
}
