import { fetch } from '@tauri-apps/plugin-http';
import { mkdir, readDir, readTextFile, writeFile, readFile, remove } from '@tauri-apps/plugin-fs';
import { join, resolveResource } from '@tauri-apps/api/path';
import { ref } from 'vue';
import { toast } from './others.ts';

const GITHUB_RAW_BASE = 'https://ghcr.mcschematic.top/https://raw.githubusercontent.com/guapi-exe/mcstools_resources/master';
const RESOURCES_JSON_URL = `${GITHUB_RAW_BASE}/resources.json`;
const validKey = (id:string) => /^[a-z0-9_-][a-z0-9._-]{0,63}$/.test(id) && !id.endsWith('.') && !['constructor','__proto__','prototype'].includes(id);

/**
 * 远程资源配置接口
 */
export interface RemoteResourceConfig {
    namespace: string;
    name?: string;
    version?: string;
    description?: string;
    authors?: string[];
    license?: string[];
    homepage?: string;
    blockCount: number;
    itemCount: number;
}

/**
 * 本地资源配置接口 (与 config.json 结构一致)
 */
export interface LocalResourceConfig {
    namespace: string;
    name?: string;
    version?: string;
    description?: string;
    authors?: string[];
    license?: string[];
    homepage?: string;
    blockCount: number;
    itemCount: number;
}

export type ResourceStatus = 'installed' | 'not-installed' | 'update-available' | 'downloading';

export interface ResourceItem {
    key: string;  // 资源的 key (如 "minecraft", "create")
    remote?: RemoteResourceConfig;
    local?: LocalResourceConfig;
    status: ResourceStatus;
    downloadProgress?: number;
}

export const resourceList = ref<ResourceItem[]>([]);
export const remoteUnavailable = ref(false);
export const isLoadingResources = ref(false);
export const downloadingResources = ref<Set<string>>(new Set());

export async function fetchRemoteResources(): Promise<Record<string, RemoteResourceConfig>> {
    try {
        const response = await fetch(RESOURCES_JSON_URL, {
            method: 'GET',
            headers: {
                'Accept': 'application/json',
                'Cache-Control': 'no-cache'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json() as Record<string, RemoteResourceConfig>;
        return Object.fromEntries(Object.entries(data).filter(([key,pack])=> validKey(key) && pack?.namespace === key));
    } catch (error) {
        console.error('Failed to fetch remote resources:', error);
        throw error;
    }
}

export async function getLocalResources(): Promise<Record<string, LocalResourceConfig>> {
    const localResources: Record<string, LocalResourceConfig> = {};
    
    try {
        const resourcePath = await resolveResource('data/resource/');
        const resourceDirs = await readDir(resourcePath);
        
        for (const dir of resourceDirs) {
            if (!dir.isDirectory) continue;
            
            try {
                const modPath = await resolveResource(`data/resource/${dir.name}`);
                const configPath = await join(modPath, 'config.json');
                const configText = await readTextFile(configPath);
                const config: LocalResourceConfig = JSON.parse(configText);
                localResources[dir.name] = config;
            } catch (err) {
                console.warn(`Failed to read config for ${dir.name}:`, err);
            }
        }
    } catch (err) {
        console.error('Failed to read local resources:', err);
    }
    
    return localResources;
}


export async function loadResourceList(): Promise<void> {
    isLoadingResources.value = true;
    remoteUnavailable.value = false;
    
    try {
        const [remoteResources, localResources] = await Promise.all([
            fetchRemoteResources().catch(err => {
                console.error('Failed to fetch remote resources:', err);
                remoteUnavailable.value = true;
                return {} as Record<string, RemoteResourceConfig>;
            }),
            getLocalResources()
        ]);
        
        const allKeys = new Set([
            ...Object.keys(remoteResources),
            ...Object.keys(localResources)
        ]);
        
        const items: ResourceItem[] = [];
        
        for (const key of allKeys) {
            const remote = remoteResources[key];
            const local = localResources[key];
            
            let status: ResourceStatus = 'not-installed';
            
            if (local && remote) {
                if (local.version && remote.version && local.version !== remote.version) {
                    status = 'update-available';
                } else {
                    status = 'installed';
                }
            } else if (local) {
                status = 'installed';
            } else {
                status = 'not-installed';
            }
            
            if (downloadingResources.value.has(key)) {
                status = 'downloading';
            }
            
            items.push({
                key,
                remote,
                local,
                status
            });
        }
        
        items.sort((a, b) => {
            const nameA = a.remote?.name || a.local?.name || a.key;
            const nameB = b.remote?.name || b.local?.name || b.key;
            return nameA.localeCompare(nameB);
        });
        
        resourceList.value = items;
        
    } finally {
        isLoadingResources.value = false;
    }
}


const RESOURCE_FILES = [
    'config.json',
    'icon.png',
    'assets/block_definition/data.min.json',
    'assets/model/data.min.json',
    'assets/atlas/data.min.json',
    'assets/atlas/atlas.png',
    'assets/opaque/blocks.json',
    'icons/data.min.json',
    'icons/atlas.png'
];

async function downloadFile(url: string): Promise<Uint8Array> {
    const response = await fetch(url, {
        method: 'GET',
    });
    
    if (!response.ok) {
        throw new Error(`Failed to download: ${url}, status: ${response.status}`);
    }
    
    const arrayBuffer = await response.arrayBuffer();
    return new Uint8Array(arrayBuffer);
}

export async function downloadResource(resourceKey: string): Promise<boolean> {
    if (!validKey(resourceKey)) return false;
    if (downloadingResources.value.has(resourceKey)) {
        toast.warning('该资源正在下载中...');
        return false;
    }
    
    downloadingResources.value.add(resourceKey);
    
    // 更新状态为下载中
    const updateProgress = (progress: number) => {
        const item = resourceList.value.find(r => r.key === resourceKey);
        if (item) {
            item.status = 'downloading';
            item.downloadProgress = progress;
        }
    };
    
    updateProgress(0);
    
    try {
        const resourcePath = await resolveResource('data/resource/');
        const modPath = await join(resourcePath, resourceKey);
        // Finish and validate the download before touching an installed pack.
        const files = new Map<string,Uint8Array>();
        let next = 0, finished = 0;
        const worker = async () => {
            while (next < RESOURCE_FILES.length) {
                const path = RESOURCE_FILES[next++];
                try {
                    const bytes = await downloadFile(`${GITHUB_RAW_BASE}/${resourceKey}/${path}`);
                    if (path.endsWith('.json')) {
                        const json = JSON.parse(new TextDecoder().decode(bytes));
                        if (path === 'config.json' && json?.namespace !== resourceKey) throw new Error('Invalid namespace');
                    } else if (bytes.length < 24 || new DataView(bytes.buffer,bytes.byteOffset).getUint32(0) !== 0x89504e47) {
                        throw new Error('Invalid PNG');
                    }
                    files.set(path, bytes);
                } catch (error) {
                    if (!path.startsWith('icons/') && path !== 'icon.png') throw error;
                }
                updateProgress(Math.round(++finished * 90 / RESOURCE_FILES.length));
            }
        };
        const completed = await Promise.allSettled([worker(),worker(),worker()]);
        for (const task of completed) if (task.status === 'rejected') throw task.reason;
        if (!files.has('icons/data.min.json') || !files.has('icons/atlas.png')) {
            files.delete('icons/data.min.json'); files.delete('icons/atlas.png');
        }
        await mkdir(modPath, {recursive:true});
        for (const dir of ['assets/block_definition','assets/model','assets/atlas','assets/opaque','icons']) {
            await mkdir(await join(modPath,dir),{recursive:true});
        }
        // Publish the version marker last, so an interrupted update remains retriable.
        for (const [path,bytes] of files) if (path !== 'config.json') await writeFile(await join(modPath,path),bytes);
        await writeFile(await join(modPath,'config.json'),files.get('config.json')!);
        const staleIcon = iconUrlCache.get(resourceKey);
        if (staleIcon) URL.revokeObjectURL(staleIcon);
        iconUrlCache.delete(resourceKey);
        updateProgress(100);
        toast.success(`资源 ${resourceKey} 下载完成！`);
        
        downloadingResources.value.delete(resourceKey);
        await loadResourceList();

        return true;
        
    } catch (error) {
        console.error(`Failed to download resource ${resourceKey}:`, error);
        toast.error(`下载资源 ${resourceKey} 失败: ${error}`);
        
        const item = resourceList.value.find(r => r.key === resourceKey);
        if (item) {
            item.status = item.local ? 'installed' : 'not-installed';
            item.downloadProgress = undefined;
        }
        downloadingResources.value.delete(resourceKey);
        
        return false;
    }
}

export async function downloadMultipleResources(resourceKeys: string[]): Promise<void> {
    for (const key of resourceKeys) {
        await downloadResource(key);
    }
}

export function getResourceDisplayName(item: ResourceItem): string {
    return item.remote?.name || item.local?.name || item.key;
}

export function getResourceDescription(item: ResourceItem): string {
    return item.remote?.description || item.local?.description || '';
}

export function getResourceVersion(item: ResourceItem): string | undefined {
    return item.remote?.version || item.local?.version;
}

export function getResourceAuthors(item: ResourceItem): string[] {
    return item.remote?.authors || item.local?.authors || [];
}

export function getResourceBlockCount(item: ResourceItem): number {
    return item.remote?.blockCount || item.local?.blockCount || 0;
}

export function getResourceItemCount(item: ResourceItem): number {
    return item.remote?.itemCount || item.local?.itemCount || 0;
}

const iconUrlCache = new Map<string, string>();


export async function getResourceIconUrl(resourceKey: string): Promise<string | null> {
    if (iconUrlCache.has(resourceKey)) {
        return iconUrlCache.get(resourceKey)!;
    }
    
    try {
        const modPath = await resolveResource(`data/resource/${resourceKey}`);
        const iconPath = await join(modPath, 'icon.png');
        const iconData = await readFile(iconPath);
        const blob = new Blob([new Uint8Array(iconData)], { type: 'image/png' });
        const url = URL.createObjectURL(blob);
        iconUrlCache.set(resourceKey, url);
        return url;
    } catch (err) {
        console.warn(`Failed to load icon for ${resourceKey}:`, err);
        return null;
    }
}

export function getRemoteIconUrl(resourceKey: string): string {
    return `${GITHUB_RAW_BASE}/${resourceKey}/icon.png`;
}

export async function deleteResource(resourceKey: string): Promise<boolean> {
    if (!validKey(resourceKey) || resourceKey === 'minecraft' || downloadingResources.value.has(resourceKey)) return false;
    try {
        const modPath = await resolveResource(`data/resource/${resourceKey}`);
        
        await remove(modPath, { recursive: true });
        
        if (iconUrlCache.has(resourceKey)) {
            const url = iconUrlCache.get(resourceKey)!;
            URL.revokeObjectURL(url);
            iconUrlCache.delete(resourceKey);
        }
        
        toast.success(`资源 ${resourceKey} 已卸载`);
        
        await loadResourceList();
        
        return true;
    } catch (error) {
        console.error(`Failed to delete resource ${resourceKey}:`, error);
        toast.error(`卸载资源 ${resourceKey} 失败: ${error}`);
        return false;
    }
}
