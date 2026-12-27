import {invoke} from "@tauri-apps/api/core";
import {save, open} from "@tauri-apps/plugin-dialog";
import {toast} from "./others.ts";
import { appConfigDir, join } from '@tauri-apps/api/path';
import { openPath } from '@tauri-apps/plugin-opener';
const getExtensions = (type: number): string[] => {
    switch (type) {
        case 1: return ['nbt'];
        case 2: return ['litematic'];
        case 3: return ['schem'];
        case 4: return ['json'];
        case 5: return ['mcstructure'];
        case 6: return ['schematic'];
        case 7: return ['bp'];
        default: return ['unknown'];
    }
};

export function ensureExtension(name: string, type: number): string {
    // A display name may come from untrusted file metadata. Never let it
    // redirect a batch copy outside the chosen directory or erase a version.
    const base = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim()
        .replace(/\.(?:nbt|schem|litematic|json|mcstructure|schematic|bp)$/i, '').replace(/[ .]+$/g, '')
    const safe = base && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base) ? base : 'blueprint'
    return Array.from(safe).slice(0, 80).join('') + '.' + getExtensions(type)[0]
}
export const copySchematic = async (
    id: number,
    sub: number,
    version: number,
    type: number,
    name: string = 'def'
) => {
    try {
        const fixedName = ensureExtension(name, type);
        const path = await save({
            defaultPath: fixedName,
            filters: [
                {
                    name: 'Schematic File',
                    extensions: getExtensions(type),
                },
            ],
        });

        if (!path) {
            toast.error(`未选择目标目录`, { timeout: 3000 });
            return;
        }

        const result = await invoke('copy_schematic', {
            id,
            sub,
            version,
            vType: type,
            target: path,
        });

        if (result) {
            toast.success(`复制成功！`, { timeout: 3000 });
        }
    } catch (error) {
        toast.error(`复制失败: ${error}`, { timeout: 3000 });
    }
};

export const openData = async () => {
    try {
        const appConfigDirPath = await appConfigDir();
        await openPath(appConfigDirPath);
    } catch (error) {
        //console.error('打开失败:', error);
        toast.error(`打开失败: ${error}`, { timeout: 3000 });
    }
};

// 批量导出
export const batchExportSchematics = async (blueprints: {
    id: number;
    sub_type: number;
    version: number;
    schematic_type: number;
    name: string;
}[]) => {
    try {
        const dir = await open({
            directory: true,
            multiple: false,
            defaultPath: await appConfigDir(),
        });

        if (!dir) {
            toast.error(`未选择目标目录`, { timeout: 3000 });
            return;
        }

        const taken = new Set<string>()
        let exported = 0
        for (const bp of blueprints) {
            const base = ensureExtension(bp.name, bp.schematic_type)
            let filename = base
            let suffix = 2
            while (taken.has(filename.toLowerCase())) {
                filename = base.replace(/\.[^.]+$/, ext => ` (${suffix++})${ext}`)
            }
            taken.add(filename.toLowerCase())
            try {
                const target = await join(dir as string, filename)
                await copySchematicTo(bp.id, bp.sub_type, bp.version, bp.schematic_type, target)
                exported++
            } catch (error) {
                if (exported === 0 && taken.size === 1) toast.error(`导出失败: ${bp.name} · ${error}`, {timeout: 3000})
            }
        }
        if (exported === blueprints.length) toast.success(`已批量导出 ${exported} 个蓝图！`)
        else toast.warning(`已导出 ${exported} 个，失败 ${blueprints.length - exported} 个，请检查同名文件和目录权限。`)
    } catch (error) {
        console.error("批量导出失败:", error);
        toast.error(`批量导出失败: ${error}`, { timeout: 3000 });
    }
};

const copySchematicTo = async (
    id: number,
    sub: number,
    version: number,
    type: number,
    targetPath: string
) => {
    return invoke("copy_schematic", {
        id,
        sub,
        version,
        vType: type,
        target: targetPath,
    });
};
