<script setup lang="ts">
import {ref, watch} from 'vue'
import {openLink} from '../../modules/others'
import {connectMcsApi, mcsConnectionDialog, mcsConnectionBusy, mcsConnectionError, mcsStatus, mcsStatusLabel, mcsSaved, mcsBlueprintCount, refreshMcsConnection, mcsErrorMessage} from '../../modules/web_schematic/mcs_api'
const keyInput = ref(''), error = ref('')
watch(mcsConnectionDialog, () => { keyInput.value = ''; error.value = '' })
async function connect() {
  if (!keyInput.value.trim() || mcsConnectionBusy.value) return
  error.value = ''
  try { await connectMcsApi(keyInput.value); mcsConnectionDialog.value = false }
  catch (cause) { error.value = mcsErrorMessage(cause) }
  finally { keyInput.value = '' }
}
async function disconnect() {
  error.value = ''
  try { await connectMcsApi('') }
  catch (cause) { error.value = mcsErrorMessage(cause) }
}
</script>
<template>
  <v-dialog v-model="mcsConnectionDialog" max-width="540" :persistent="mcsConnectionBusy" scrollable>
    <v-card class="site-dialog">
      <v-card-title class="section-heading">
        {{ $t('desktop.siteAccount') }}
        <v-btn icon="mdi-close" size="small" variant="text" :disabled="mcsConnectionBusy" :aria-label="$t('desktop.close')" @click="mcsConnectionDialog = false" />
      </v-card-title>
      <v-card-text>
        <div class="connection-status" role="status">
          <v-icon size="25" :icon="mcsStatus === 'connected' ? 'mdi-cloud-check-outline' : 'mdi-cloud-outline'" :color="mcsStatus === 'connected' ? 'primary' : undefined" />
          <div>
            <strong>{{ mcsStatusLabel }}</strong>
            <p v-if="mcsBlueprintCount != null" class="ui-muted">{{ $t('desktop.siteCount',{count:mcsBlueprintCount.toLocaleString()}) }}</p>
          </div>
          <v-spacer/>
          <v-btn variant="text" size="small" append-icon="mdi-open-in-new" @click="openLink('https://www.mcschematic.top/account')">{{ $t('desktop.siteOpenAccount') }}</v-btn>
        </div>
        <v-text-field v-model="keyInput" :label="mcsSaved ? $t('desktop.siteChangeKey') : 'API Key'" type="password" autocomplete="off" spellcheck="false" variant="outlined" prepend-inner-icon="mdi-key-outline" :disabled="mcsConnectionBusy" hide-details @keyup.enter="connect" />
        <div class="api-scopes">{{ $t('desktop.siteScopes') }} <code>account:read</code><code>public:read</code></div>
        <v-alert v-if="error || mcsConnectionError" type="warning" variant="tonal" class="mt-3" density="compact">{{ error || mcsConnectionError }}</v-alert>
      </v-card-text>
      <v-card-actions class="flex-wrap">
        <v-btn v-if="mcsSaved" color="error" variant="text" :disabled="mcsConnectionBusy" @click="disconnect">{{ $t('desktop.siteDisconnect') }}</v-btn>
        <v-spacer />
        <v-btn v-if="(mcsSaved && mcsStatus !== 'connected') || mcsConnectionError" variant="outlined" :disabled="mcsConnectionBusy || mcsStatus === 'checking' || mcsStatus === 'restoring'" @click="refreshMcsConnection">{{ $t('desktop.retry') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="mcsConnectionBusy" :disabled="!keyInput.trim()" @click="connect">{{ $t('desktop.siteConnect') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
<style scoped>
.connection-status { display: flex; align-items: center; gap: 12px; padding: 12px 10px 12px 16px; border-radius: 10px; background: var(--ui-soft); margin-bottom: 22px; }
.api-scopes { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: .85rem; margin-top: 12px; color: var(--ui-muted); }
.api-scopes code { padding: 2px 6px; border-radius: 5px; background: var(--ui-soft); font-size: .82rem; user-select: text; }
.site-dialog .v-card-actions { border-top: 1px solid var(--ui-line); }
</style>
