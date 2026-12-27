import type {Router} from 'vue-router'
import {activeTools, fetch_data, schematic_id, schematicData} from './tools_data'

// All entry points use the database ID, never the visible row index. An
// already-open source retains its editing session and unsaved changes.
export function openBlueprint(router: Router, id: number, tab?: 'schematic' | 'threeD') {
  if (!Number.isSafeInteger(id) || id <= 0) return
  if (schematic_id.value !== id || schematicData.value?.id !== id) {
    // fetch_data selects the ID synchronously and exposes errors to the editor.
    void fetch_data(id).catch(() => {})
  }
  if (tab) activeTools.value = tab
  return router.push({name: 'tools'})
}
