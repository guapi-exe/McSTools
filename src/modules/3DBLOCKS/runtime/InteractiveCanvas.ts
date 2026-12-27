import {mat4} from 'gl-matrix'
import {VIEW_FOV} from './viewPresets'

export interface CameraState {
    xRotation: number
    yRotation: number
    viewDist: number
    position?: [number, number, number]
}
export interface RayData {
    rayOrigin: [number, number, number]
    rayDir: [number, number, number]
}

export class InteractiveCanvas {
    private xRotation = 0.8
    private yRotation = 0.5
    private viewDist = 32
    private cameraPosition: [number, number, number] = [0, 0, 0]
    private canvas: HTMLCanvasElement
    private onBlockHover?: (rayData: RayData | null) => void
    private onBlockClick?: (rayData: RayData) => void
    private onEditPointer?: (phase: 'start' | 'move' | 'end', rayData: RayData | null) => boolean
    private keysPressed: Set<string> = new Set()
    private orbitControls = true
    private isAnimating = false
    private disposed = false
    private framePending = false
    private hoverFramePending = false
    private pendingHoverPoint: [number, number] | null = null
    private hoverPausedUntil = 0
    private readonly events = new AbortController()
    private lastAnimationTime = 0
    private resizeObserver: ResizeObserver | null = null

    constructor(
        canvas: HTMLCanvasElement,
        camera: CameraState = {xRotation: 0.8, yRotation: 0.5, viewDist: 32},
        private readonly onRender: (view: mat4) => void,
        private center?: [number, number, number],

    ) {
        this.canvas = canvas
        this.xRotation = camera.xRotation
        this.yRotation = camera.yRotation
        this.viewDist = camera.viewDist
        this.center = this.center || [0, 0, 0]
        this.cameraPosition = camera.position
            ? [...camera.position]
            : this.getOrbitCameraPosition(this.center, this.viewDist, this.xRotation, this.yRotation)
        type Point = [number, number]
        const pointers = new Map<number, Point>()
        let anchor: Point | null = null
        let clickStart: Point | null = null
        let editing = false
        let dragged = false
        let pan = false

        const endGesture = () => {
            if (editing) this.onEditPointer?.('end', null)
            editing = false
            clickStart = anchor = null
            pointers.clear()
        }
        canvas.addEventListener('pointerdown', event => {
            if (event.button > 2) return
            this.pauseHover()
            canvas.focus({preventScroll: true})
            canvas.setPointerCapture(event.pointerId)
            const point: Point = [event.clientX, event.clientY]
            pointers.set(event.pointerId, point)
            if (pointers.size > 1) {
                if (editing) this.onEditPointer?.('end', null)
                editing = false
                dragged = true
                return
            }
            anchor = clickStart = point
            dragged = false
            pan = event.button !== 0
            editing = !pan && !!this.onEditPointer?.('start', this.clientToRay(...point))
        }, {signal: this.events.signal})
        canvas.addEventListener('pointermove', event => {
            const before = pointers.get(event.pointerId)
            if (!before) {
                if (event.pointerType !== 'touch' && this.onBlockHover) this.scheduleHover(event.clientX, event.clientY)
                return
            }
            const point: Point = [event.clientX, event.clientY]
            pointers.set(event.pointerId, point)
            if (pointers.size === 2) {
                const other = Array.from(pointers).find(([id]) => id !== event.pointerId)![1]
                const previous = Math.hypot(before[0] - other[0], before[1] - other[1])
                const current = Math.hypot(point[0] - other[0], point[1] - other[1])
                if (previous > 1 && current > 1) this.zoomTo(this.viewDist * previous / current)
                this.panBy((point[0] - before[0]) / 2, (point[1] - before[1]) / 2)
            } else if (pointers.size === 1 && anchor) {
                if (editing) { this.onEditPointer?.('move', this.clientToRay(...point)); return }
                if (!dragged && clickStart && Math.hypot(point[0] - clickStart[0], point[1] - clickStart[1]) < 4) return
                dragged = true
                const dx = point[0] - anchor[0], dy = point[1] - anchor[1]
                if (pan) this.panBy(dx, dy)
                else this.rotateBy(dx / 100, dy / 100)
                anchor = point
            }
            this.redraw()
        }, {signal: this.events.signal})
        const release = (event: PointerEvent) => {
            if (!pointers.delete(event.pointerId)) return
            if (!pointers.size) {
                if (event.type === 'pointerup' && !pan && !dragged && !editing && clickStart) {
                    const ray = this.clientToRay(event.clientX, event.clientY)
                    if (ray) this.onBlockClick?.(ray)
                }
                endGesture()
            } else {
                anchor = pointers.values().next().value ?? null
                clickStart = null
                dragged = true
            }
            this.pauseHover(80)
        }
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
            canvas.addEventListener(type, release, {signal: this.events.signal})
        canvas.addEventListener('contextmenu', event => event.preventDefault(), {signal: this.events.signal})
        canvas.addEventListener('pointerleave', () => {
            this.pendingHoverPoint = null
            this.onBlockHover?.(null)
        }, {signal: this.events.signal})
        canvas.addEventListener('wheel', event => {
            event.preventDefault()
            this.pauseHover(120)
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1
            this.zoomTo(this.viewDist * Math.exp(Math.max(-1, Math.min(1, event.deltaY * unit / 600))))
            this.redraw()
        }, {signal: this.events.signal, passive: false})
        this.redraw()

        window.addEventListener('keydown', (evt) => {
            if (this.shouldIgnoreKeyboardEvent(evt)) return
            const key = evt.key.toLowerCase()
            const handled = this.isHandledNavigationKey(key)
            const modifier = key === 'shift' || key === 'control'
            if (!handled && !modifier) return
            if (handled) {
                evt.preventDefault()
            }
            this.keysPressed.add(key)
            if (handled) this.pauseHover(120)
            if (handled && !this.isAnimating) {
                this.animate()
            }
        }, { signal: this.events.signal })

        window.addEventListener('keyup', (evt) => {
            this.keysPressed.delete(evt.key.toLowerCase())
        }, { signal: this.events.signal })
        window.addEventListener('blur', () => {
            endGesture()
            this.keysPressed.clear()
            this.isAnimating = false
        }, { signal: this.events.signal })
        if (typeof ResizeObserver !== 'undefined') {
            this.resizeObserver = new ResizeObserver(() => this.redraw())
            this.resizeObserver.observe(canvas)
        }
    }

    public setBlockHoverHandler(handler: (rayData: RayData | null) => void) {
        this.onBlockHover = handler
    }

    public setBlockClickHandler(handler: (rayData: RayData) => void) { this.onBlockClick = handler }
    public setEditPointerHandler(handler: (phase: 'start' | 'move' | 'end', rayData: RayData | null) => boolean) { this.onEditPointer = handler }
    public clientToRay(clientX: number, clientY: number): RayData | null {
        const rect = this.canvas.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return null
        return this.screenToRay((clientX - rect.left) * this.canvas.width / rect.width,
            (clientY - rect.top) * this.canvas.height / rect.height)
    }

    private pauseHover(ms = 100) {
        this.hoverPausedUntil = performance.now() + ms
        this.pendingHoverPoint = null
        this.onBlockHover?.(null)
    }

    private scheduleHover(clientX: number, clientY: number) {
        if (performance.now() < this.hoverPausedUntil) return
        this.pendingHoverPoint = [clientX, clientY]
        if (this.hoverFramePending) return
        this.hoverFramePending = true
        requestAnimationFrame(() => {
            this.hoverFramePending = false
            const point = this.pendingHoverPoint
            this.pendingHoverPoint = null
            if (!point || this.disposed || performance.now() < this.hoverPausedUntil) return

            const rect = this.canvas.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) return
            const scaleX = this.canvas.width / rect.width
            const scaleY = this.canvas.height / rect.height
            const x = (point[0] - rect.left) * scaleX
            const y = (point[1] - rect.top) * scaleY
            this.onBlockHover?.(this.screenToRay(x, y))
        })
    }

    private shouldIgnoreKeyboardEvent(evt: KeyboardEvent) {
        return evt.defaultPrevented || evt.altKey || evt.metaKey || evt.target !== this.canvas
    }

    setOrbitControls(enabled: boolean) { this.orbitControls = enabled }

    private rotateBy(yaw: number, pitch: number) {
        if (!yaw && !pitch) return
        const forward = this.getWorldDirection([0, 0, -1])
        const pivot = this.cameraPosition.map((value, axis) => value + forward[axis] * this.viewDist) as [number, number, number]
        this.yRotation += yaw
        this.xRotation = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.xRotation + pitch))
        if (this.orbitControls) this.cameraPosition = this.getOrbitCameraPosition(pivot, this.viewDist, this.xRotation, this.yRotation)
    }

    private panBy(dx: number, dy: number) {
        const scale = 2 * this.viewDist * Math.tan(VIEW_FOV / 2) / Math.max(1, this.canvas.clientHeight)
        this.translateCamera(this.getWorldDirection([1, 0, 0]), -dx * scale)
        this.translateCamera(this.getWorldDirection([0, 1, 0]), dy * scale)
    }

    private zoomTo(distance: number) {
        const next = Math.max(1, distance)
        this.translateCamera(this.getWorldDirection([0, 0, -1]), this.viewDist - next)
        this.viewDist = next
    }

    private isHandledNavigationKey(key: string) {
        return [
            'w', 'a', 's', 'd',
            'q', 'e',
            'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
            '+', '=', '-', '_',
        ].includes(key)
    }

    public getCameraPosition(): [number, number, number] {
        return [...this.cameraPosition]
    }

    public getCameraState(): CameraState {
        return {
            xRotation: this.xRotation,
            yRotation: this.yRotation,
            viewDist: this.viewDist,
            position: [...this.cameraPosition],
        }
    }

    public setOrbitView(
        xRotation: number,
        yRotation: number,
        viewDist: number,
        focus: [number, number, number] = this.center ?? [0, 0, 0],
    ) {
        this.xRotation = xRotation
        this.yRotation = yRotation
        this.viewDist = Math.max(1, viewDist)
        this.center = [...focus]
        this.cameraPosition = this.getOrbitCameraPosition(focus, this.viewDist, this.xRotation, this.yRotation)
        this.redraw()
    }

    /**
     * 将屏幕坐标转换为射线
     */
    public screenToRay(screenX: number, screenY: number): RayData | null {
        if (!this.center) return null

        const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight)
        const tangent = Math.tan(VIEW_FOV / 2)
        const x = (2 * screenX / this.canvas.width - 1) * tangent * aspect
        const y = (1 - 2 * screenY / this.canvas.height) * tangent
        return {rayOrigin: [...this.cameraPosition], rayDir: this.getWorldDirection([x, y, -1])}
    }

    private createViewMatrix() {
        const view = mat4.create()
        mat4.rotate(view, view, this.xRotation, [1, 0, 0])
        mat4.rotate(view, view, this.yRotation, [0, 1, 0])
        mat4.translate(view, view, [-this.cameraPosition[0], -this.cameraPosition[1], -this.cameraPosition[2]])
        return view
    }

    private getOrbitCameraPosition(
        focus: [number, number, number],
        viewDist: number,
        xRotation: number,
        yRotation: number,
    ): [number, number, number] {
        const view = mat4.create()
        mat4.translate(view, view, [0, 0, -viewDist])
        mat4.rotate(view, view, xRotation, [1, 0, 0])
        mat4.rotate(view, view, yRotation, [0, 1, 0])
        mat4.translate(view, view, [-focus[0], -focus[1], -focus[2]])
        const invView = mat4.create()
        mat4.invert(invView, view)
        return [invView[12], invView[13], invView[14]]
    }

    private getWorldDirection(local: [number, number, number]): [number, number, number] {
        const rotation = mat4.create()
        mat4.rotate(rotation, rotation, this.xRotation, [1, 0, 0])
        mat4.rotate(rotation, rotation, this.yRotation, [0, 1, 0])
        const invRotation = mat4.create()
        mat4.invert(invRotation, rotation)
        const dir: [number, number, number] = [
            invRotation[0] * local[0] + invRotation[4] * local[1] + invRotation[8] * local[2],
            invRotation[1] * local[0] + invRotation[5] * local[1] + invRotation[9] * local[2],
            invRotation[2] * local[0] + invRotation[6] * local[1] + invRotation[10] * local[2],
        ]
        const len = Math.hypot(dir[0], dir[1], dir[2])
        if (len > 0) {
            dir[0] /= len
            dir[1] /= len
            dir[2] /= len
        }
        return dir
    }

    private translateCamera(direction: [number, number, number], distance: number) {
        this.cameraPosition[0] += direction[0] * distance
        this.cameraPosition[1] += direction[1] * distance
        this.cameraPosition[2] += direction[2] * distance
    }

    public redraw() {
        if (this.disposed) return
        if (this.framePending) return
        this.framePending = true
        requestAnimationFrame(() => {
            this.framePending = false
            this.renderImmediately()
        })
    }

    public renderImmediately() {
        if (this.disposed) return
        this.yRotation = this.yRotation % (Math.PI * 2)
        this.xRotation = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.xRotation))
        this.viewDist = Math.max(1, this.viewDist)

        this.onRender(this.createViewMatrix())
    }

    private animate(now = performance.now()) {
        if (this.disposed) return
        this.isAnimating = true
        if (!this.hasActiveNavigationKey()) {
            this.isAnimating = false
            this.lastAnimationTime = 0
            return
        }
        const deltaSeconds = this.lastAnimationTime > 0
            ? Math.min(0.05, Math.max(0.001, (now - this.lastAnimationTime) / 1000))
            : 1 / 60
        this.lastAnimationTime = now

        const speedScale = (this.keysPressed.has('shift') ? 2.5 : 1) * (this.keysPressed.has('control') ? 0.3 : 1)
        const moveSpeed = Math.max(1.2, Math.min(12, this.viewDist * 0.12)) * deltaSeconds * speedScale
        const rotateSpeed = 1.35 * deltaSeconds * speedScale
        const zoomSpeed = Math.max(1.2, Math.min(12, this.viewDist * 0.12)) * deltaSeconds * speedScale
        const forward = this.getWorldDirection([0, 0, -1])
        const right = this.getWorldDirection([1, 0, 0])

        if (this.keysPressed.has('w')) {
            this.translateCamera(forward, moveSpeed)
        }
        if (this.keysPressed.has('s')) {
            this.translateCamera(forward, -moveSpeed)
        }
        if (this.keysPressed.has('a')) {
            this.translateCamera(right, -moveSpeed)
        }
        if (this.keysPressed.has('d')) {
            this.translateCamera(right, moveSpeed)
        }
        if (this.keysPressed.has('q')) this.cameraPosition[1] -= moveSpeed
        if (this.keysPressed.has('e')) this.cameraPosition[1] += moveSpeed
        this.rotateBy((Number(this.keysPressed.has('arrowright')) - Number(this.keysPressed.has('arrowleft'))) * rotateSpeed,
            (Number(this.keysPressed.has('arrowdown')) - Number(this.keysPressed.has('arrowup'))) * rotateSpeed)
        if (this.keysPressed.has('+') || this.keysPressed.has('=')) this.zoomTo(this.viewDist - zoomSpeed)
        if (this.keysPressed.has('-') || this.keysPressed.has('_')) this.zoomTo(this.viewDist + zoomSpeed)
        this.renderImmediately()
        requestAnimationFrame((time) => this.animate(time))
    }

    private hasActiveNavigationKey() {
        for (const key of this.keysPressed) {
            if (this.isHandledNavigationKey(key)) return true
        }
        return false
    }

    public dispose() {
        this.disposed = true
        this.keysPressed.clear()
        this.onBlockHover = undefined
        this.onBlockClick = undefined
        this.onEditPointer = undefined
        this.resizeObserver?.disconnect()
        this.resizeObserver = null
        this.events.abort()
    }

}
