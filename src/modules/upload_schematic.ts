import {ref} from "vue";
import {invoke} from "@tauri-apps/api/core";
import {userData} from "./user_data.ts";
import {toast} from "./others.ts";
import {fetch_data, schematic_id} from "./tools_data.ts";

export const files = ref<File[]>([]);
export const uploadStatus = ref<'idle' | 'uploading' | 'success' | 'error'>('idle');
export const uploadError = ref<string | null>(null);
export const progressTimer = ref<number | null>(null)
export const progressValue = ref(100)
export const localSchematicsRefreshVersion = ref(0)
export const duplicateImport = ref<{name: string, id: number, remaining: number} | null>(null)
export const applyToDuplicates = ref(false)
let answerDuplicate: ((keep: boolean) => void) | undefined
export function resolveDuplicate(keep: boolean) {
    const resolve = answerDuplicate
    answerDuplicate = undefined
    duplicateImport.value = null
    resolve?.(keep)
}
const directoryByFile = new WeakMap<File, string>()
export function rememberDirectory(file: File, folder: string) { directoryByFile.set(file, folder) }

// Length-prefixed UTF-8 metadata followed by the original file. Large inputs
// must not be stringified as an array with one JS number per byte.
async function uploadFile(file: File, updateId: number, keep: boolean) {
    const relative = file.webkitRelativePath ?? ''
    const folder = directoryByFile.get(file) ?? relative.slice(0, Math.max(0, relative.lastIndexOf('/')))
    const meta = new TextEncoder().encode(JSON.stringify({protocol: 1, name: file.name,
        update_id: updateId === -1 ? null : updateId, folder, keep_duplicate: keep}))
    if (meta.length > 8192) throw new Error('文件名或目录过长')
    const data = new Uint8Array(await file.arrayBuffer())
    const body = new Uint8Array(4 + meta.length + data.byteLength)
    new DataView(body.buffer).setUint32(0, meta.length, true)
    body.set(meta, 4)
    body.set(data, 4 + meta.length)
    return invoke<{id: number, duplicate: boolean}>('encode_uploaded_schematic', body)
}
// Keep aligned with native parse_limits::MAX_INPUT_BYTES. Check before the
// WebView allocates an ArrayBuffer/IPC number array, not after the upload.
const MAX_SOURCE_INPUT_BYTES = 256 * 1024 * 1024
export const blueprintExtensions = ['nbt', 'litematic', 'schem', 'json', 'mcstructure', 'schematic', 'bp'] as const
export const blueprintAccept = blueprintExtensions.map(ext => `.${ext}`).join(',')
export function isBlueprintFile(file: Pick<File, 'name'>) {
    const dot = file.name.lastIndexOf('.')
    return dot > 0 && blueprintExtensions.some(ext => file.name.slice(dot + 1).toLowerCase() === ext)
}

export const markLocalSchematicsDirty = () => {
    localSchematicsRefreshVersion.value += 1
}

export const handleUpload = async (update_id: number) => {
    if (files.value.length === 0 || uploadStatus.value === 'uploading') return;
    const pendingFiles = [...files.value]
    if (progressTimer.value !== null) {
        window.clearInterval(progressTimer.value)
        progressTimer.value = null
    }
    progressValue.value = 100

    uploadStatus.value = 'uploading';
    uploadError.value = null;

    try {
        const unsupported = pendingFiles.find(file => !isBlueprintFile(file))
        if (unsupported) throw new Error(`不支持的蓝图文件：${unsupported.name}`)
        let skipped = 0, failed = 0
        let firstFailure: {name: string, reason: string} | undefined
        let duplicatePolicy: boolean | undefined
        for (const [index, file] of pendingFiles.entries()) {
            try {
                if (file.size > MAX_SOURCE_INPUT_BYTES) {
                    throw new Error(`${file.name} 超过 256 MiB 原文件上限；NBT 解压后上限为 1 GiB`)
                }
                const result = await uploadFile(file, update_id, duplicatePolicy === true)
                if (result?.duplicate) {
                    const keep = duplicatePolicy ?? await new Promise<boolean>(resolve => {
                        answerDuplicate = resolve
                        applyToDuplicates.value = false
                        duplicateImport.value = {name: file.name, id: result.id, remaining: pendingFiles.length - index - 1}
                    })
                    if (applyToDuplicates.value) duplicatePolicy = keep
                    if (!keep) { skipped++; continue }
                    await uploadFile(file, update_id, true)
                }
                if (update_id === -1 && userData.value) userData.value.schematics = (userData.value.schematics ?? 0) + 1
                markLocalSchematicsDirty()
            } catch (error) {
                if (update_id !== -1 || pendingFiles.length === 1) throw error
                failed++
                firstFailure ??= { name: file.name, reason: error instanceof Error ? error.message : String(error) }
            }
        }
        if (firstFailure) {
            const count = pendingFiles.length - skipped - failed
            uploadStatus.value = 'error'
            uploadError.value = firstFailure.reason
            startProgressTimer()
            toast.error(`已导入 ${count} 个，跳过 ${skipped} 个，失败 ${failed} 个。${firstFailure.name}：${firstFailure.reason}`, {timeout: 6000})
            return count
        }
        if (update_id !== -1 && schematic_id.value === update_id) {
            await fetch_data(update_id)
        }

        uploadStatus.value = 'success';
        startProgressTimer()
        toast.success(update_id !== -1 ? '蓝图已更新' : `已导入 ${pendingFiles.length - skipped} 个蓝图${skipped ? `，跳过 ${skipped} 个重复文件` : ''}`, {
            timeout: 2000
        });
        return pendingFiles.length - skipped
    } catch (err) {
        uploadStatus.value = 'error';
        uploadError.value = err instanceof Error ? err.message : typeof err === 'string' ? err : '文件上传失败';
        startProgressTimer()
        toast.error(uploadError.value, {
            timeout: 3000
        });
    }
};
const startProgressTimer = () => {
    const duration = 2500
    const interval = 50
    const steps = duration / interval
    let currentStep = 0

    progressTimer.value = window.setInterval(() => {
        currentStep++
        progressValue.value = 100 - (currentStep / steps) * 100

        if (currentStep >= steps) {
            uploadStatus.value = 'idle'
            files.value = []
            if (progressTimer.value) {
                window.clearInterval(progressTimer.value)
            }
        }
    }, interval)
}
