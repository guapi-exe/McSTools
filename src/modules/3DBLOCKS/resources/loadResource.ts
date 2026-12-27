import {join, resolveResource} from '@tauri-apps/api/path';
import { readTextFile, readDir, readFile } from '@tauri-apps/plugin-fs';
import {
    BlockDefinition,
    BlockModel,
    Identifier,
    TextureAtlas,
    upperPowerOfTwo
} from "deepslate";
import {blockResources} from "./ResourceStore";
import {blockIconSpriteMap} from './IconSprites';
import {localPacks, readPack, validateTextureLinks, type ModPack} from './modAssets';
import {layoutAtlas} from './atlasLayout';

const yieldToMainThread = async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

interface ConfigData {
    namespace: string;
    blockCount: number;
    itemCount: number;
}

interface OpaqueBlocksData {
    opaque: string[];
}

interface ResourceData {
    namespace: string;
    blockDefinitions: Record<string, BlockDefinition>;
    blockModels: Record<string, BlockModel>;
    atlasImage: HTMLImageElement | HTMLCanvasElement;
    rawUvMap: Record<string, [number, number, number, number]>;
    opaqueBlocks: Set<string>;
    iconAtlasUrl?: string;
    iconUvMap?: Record<string, [number, number, number, number]>;
}

/**
 * 加载单个模组的资源
 */
async function loadModResource(modName: string): Promise<ResourceData | null> {
    try {
        const modPath = await resolveResource(`data/resource/${modName}`);
        
        const configPath = await join(modPath, 'config.json');
        const configText = await readTextFile(configPath);
        const config: ConfigData = JSON.parse(configText);
        
        const assetsPath = await join(modPath, 'assets');
        
        const blockDefPath = await join(assetsPath, 'block_definition/data.min.json');
        const blockDefText = await readTextFile(blockDefPath);
        const blockstates = JSON.parse(blockDefText);
        
        const modelsPath = await join(assetsPath, 'model/data.min.json');
        const modelsText = await readTextFile(modelsPath);
        const models = JSON.parse(modelsText);
        
        const atlasPath = await join(assetsPath, 'atlas/data.min.json');
        const atlasText = await readTextFile(atlasPath);
        const uvMap = JSON.parse(atlasText);
        
        const opaquePath = await join(assetsPath, 'opaque/blocks.json');
        const opaqueText = await readTextFile(opaquePath);
        const opaqueData: OpaqueBlocksData = JSON.parse(opaqueText);
        
        const atlasImgPath = await join(assetsPath, 'atlas/atlas.png');
        const atlasImgData = await readFile(atlasImgPath);
        const atlasBlob = new Blob([new Uint8Array(atlasImgData)], { type: 'image/png' });
        const atlasUrl = URL.createObjectURL(atlasBlob);
        
        const atlasImage = await new Promise<HTMLImageElement>((resolve, reject) => {
            const image = new Image();
            image.onload = () => {
                URL.revokeObjectURL(atlasUrl);
                resolve(image);
            };
            image.onerror = event => { URL.revokeObjectURL(atlasUrl); reject(event) };
            image.src = atlasUrl;
        });
        
        const blockDefinitions: Record<string, BlockDefinition> = {};
        Object.keys(blockstates).forEach(id => {
            const fullId = `${config.namespace}:${id}`;
            blockDefinitions[fullId] = BlockDefinition.fromJson(blockstates[id]);
        });
        
        const blockModels: Record<string, BlockModel> = {};
        Object.keys(models).forEach(id => {
            const fullId =`${config.namespace}:${id}`;
            blockModels[fullId] = BlockModel.fromJson(models[id]);
        });
        
        const rawUvMap: Record<string, [number, number, number, number]> = {};
        Object.keys(uvMap).forEach(id => {
            const [u, v, du, dv] = uvMap[id];
            const dv2 = (du !== dv && id.startsWith('block/')) ? du : dv;
            const fullId = new Identifier(config.namespace, id).toString();
            rawUvMap[fullId] = [u, v, u + du, v + dv2];
        });
        
        
        const opaqueBlocks = new Set<string>(
            opaqueData.opaque.map(id => id.includes(':') ? id : `${config.namespace}:${id}`)
        );
        
        let iconAtlasUrl: string | undefined;
        let iconUvMap: Record<string, [number, number, number, number]> | undefined;
        try {
            const iconsPath = await join(modPath, 'icons');
            const iconDataPath = await join(iconsPath, 'data.min.json');
            const iconDataText = await readTextFile(iconDataPath);
            const iconData = JSON.parse(iconDataText);
            
            const iconAtlasPath = await join(iconsPath, 'atlas.png');
            const iconAtlasImgData = await readFile(iconAtlasPath);
            const iconBlob = new Blob([new Uint8Array(iconAtlasImgData)], { type: 'image/png' });
            iconAtlasUrl = URL.createObjectURL(iconBlob);
            
            const iconImage = await new Promise<HTMLImageElement>((resolve, reject) => {
                const img = new Image();
                img.onload = () => resolve(img);
                img.onerror = reject;
                img.src = iconAtlasUrl!;
            });
            
            const iconWidth = iconImage.width;
            const iconHeight = iconImage.height;
            iconUvMap = {};
            Object.entries(iconData).forEach(([id, coords]: [string, any]) => {
                const [x, y, w, h] = coords;
                iconUvMap![id] = [x / iconWidth, y / iconHeight, (x + w) / iconWidth, (y + h) / iconHeight];
            });
        } catch (iconErr) {
            if (iconAtlasUrl) URL.revokeObjectURL(iconAtlasUrl);
            iconAtlasUrl = undefined;
            console.warn(`Failed to load icons for ${modName}, will skip:`, iconErr);
        }
        
        return {
            namespace: config.namespace,
            blockDefinitions,
            blockModels,
            atlasImage,
            rawUvMap,
            opaqueBlocks,
            iconAtlasUrl,
            iconUvMap
        };
        
    } catch (err) {
        console.error(`Failed to load resource for ${modName}:`, err);
        return null;
    }
}

/** Use the first animation frame and the same 16px grid as vanilla blocks.
 * Decode one PNG at a time so a large mod does not retain every bitmap. */
export async function buildStaticResource(pack: ModPack): Promise<ResourceData> {
    const {namespace} = pack;
    const blockDefinitions: Record<string, BlockDefinition> = {};
    const blockModels: Record<string, BlockModel> = {};
    for (const [id, def] of Object.entries(pack.definitions)) {
        blockDefinitions[`${namespace}:${id}`] = BlockDefinition.fromJson(def);
    }
    for (const [id, model] of Object.entries(pack.models)) {
        blockModels[`${namespace}:${id}`] = BlockModel.fromJson(model);
    }
    const textures = Object.entries(pack.textures);
    const atlasSize = upperPowerOfTwo(Math.max(1, Math.ceil(Math.sqrt(textures.length))) * 16);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = atlasSize;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const rawUvMap: ResourceData['rawUvMap'] = {};
    try {
        for (let i = 0; i < textures.length; i++) {
            const [id, blob] = textures[i];
            const x = (i * 16) % atlasSize, y = Math.floor(i * 16 / atlasSize) * 16;
            const bitmap = await createImageBitmap(blob);
            try {
                ctx.drawImage(bitmap, 0, 0, bitmap.width, Math.min(bitmap.height, bitmap.width), x,y,16,16);
                rawUvMap[`${namespace}:${id}`] = [x,y,x+16,y+16];
            } finally {bitmap.close()}
        }
        return {namespace, blockDefinitions, blockModels, atlasImage:canvas, rawUvMap, opaqueBlocks:new Set()};
    } catch (error) {canvas.width = canvas.height = 0;throw error}
}

export async function loadResource() {
    try {
        const resourcePath = await resolveResource('data/resource/');
        const resourceDirs = await readDir(resourcePath);

        const modDirs = resourceDirs.filter(dir => dir.isDirectory);
        const validResources: ResourceData[] = [];
        for (let i = 0; i < modDirs.length; i++) {
            const resource = await loadModResource(modDirs[i].name);
            if (resource) {
                validResources.push(resource);
            }
            if (i % 2 === 0) {
                await yieldToMainThread();
            }
        }
        
        const installed = new Set(validResources.map(r=>r.namespace));
        for (const {namespace} of await localPacks().catch(()=>[])) {
            if (installed.has(namespace)) continue;
            try {
                const pack = await readPack(namespace);
                if (pack) validResources.push(await buildStaticResource(pack));
            } catch { console.warn('Skipped unavailable local block resources:',namespace) }
        }
        if (validResources.length === 0) {
            console.error('No valid resources loaded');
            return null;
        }
        
        const mergedBlockDefinitions: Record<string, BlockDefinition> = {};
        const mergedBlockModels: Record<string, BlockModel> = {};
        const mergedOpaqueBlocks = new Set<string>();
        const previousUrls = new Set(Object.values(blockIconSpriteMap).map(sprite=>sprite.atlasUrl));
        for (const url of previousUrls) URL.revokeObjectURL(url);
        for (const key of Object.keys(blockIconSpriteMap)) delete blockIconSpriteMap[key];
        
        validResources.forEach(resource => {
            Object.assign(mergedBlockDefinitions, resource.blockDefinitions);
            Object.assign(mergedBlockModels, resource.blockModels);
            resource.opaqueBlocks.forEach(id => mergedOpaqueBlocks.add(id));
        });
        
        const {size,frames} = layoutAtlas(validResources);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d')!;
        ctx.imageSmoothingEnabled = false;
        const mergedUvMap: Record<string, [number, number, number, number]> = {};
        for (const {source,id,u,v,width:w,height:h,x,y} of frames) {
            ctx.drawImage(validResources[source].atlasImage, u,v,w,h, x,y,w,h);
            mergedUvMap[id] = [x/size, y/size, (x+w)/size, (y+h)/size];
        }
        const mergedAtlasData = ctx.getImageData(0,0,size,size);
        canvas.width = canvas.height = 0;
        for (let i = 0; i < validResources.length; i++) {
            const resource = validResources[i];
            if (resource.iconAtlasUrl && resource.iconUvMap) {
                Object.entries(resource.iconUvMap).forEach(([id, uv]) => {
                    blockIconSpriteMap[id] = {
                        atlasUrl: resource.iconAtlasUrl!,
                        uv
                    };
                });
            }
            
            if (i % 2 === 0) {
                await yieldToMainThread();
            }
        }
        
        const mergedTextureAtlas = new TextureAtlas(mergedAtlasData, mergedUvMap);
        const models = Object.entries(mergedBlockModels)
        for (let i = 0; i < models.length; i++) {
            const [name,model] = models[i]
            model.flatten({ 
                getBlockModel: (id: Identifier) => mergedBlockModels[id.toString()] || null 
            });
            // A local child may introduce a cycle only after vanilla parent
            // textures are inherited. Never let it reach getTexture's loop.
            if (!name.startsWith('minecraft:')) {
                const {textures} = model as unknown as {textures?:Record<string,string>};
                try { validateTextureLinks(textures, name) }
                catch { delete mergedBlockModels[name] }
            }
            if (i % 150 === 0) {
                await yieldToMainThread();
            }
        }
        blockResources.value = {
            getBlockDefinition(id: Identifier) {
                return mergedBlockDefinitions[id.toString()] || null;
            },
            getBlockModel(id: Identifier) {
                return mergedBlockModels[id.toString()] || null;
            },
            getTextureUV(id: Identifier) {
                return mergedTextureAtlas.getTextureUV(id);
            },
            getTextureAtlas() {
                return mergedTextureAtlas.getTextureAtlas();
            },
            getBlockFlags(id: Identifier) {
                return {
                    opaque: mergedOpaqueBlocks.has(id.toString())
                };
            },
            getBlockProperties() {
                return null;
            },
            getDefaultBlockProperties() {
                return {};
            },
            getItemModel() {
                return null
            },
            getItemComponents() {
                return null
            },

        };
        
        console.log(`Loaded ${validResources.length} mod resources:`, 
            validResources.map(r => r.namespace).join(', '));
        return blockResources.value;

    } catch (err) {
        console.error('Failed to load resources:', err);
    }
}
