<script setup lang="ts">

import {navigationGuard} from "../modules/navigation.ts";
import {ref} from "vue";
import {onBeforeRouteLeave} from "vue-router";
import baseSetting from "../units/settings/baseSetting.vue";
import resourceSetting from "../units/settings/resourceSetting.vue";
import { useI18n } from 'vue-i18n';

const { t: $t } = useI18n()
const active = ref('base')

onBeforeRouteLeave(navigationGuard)
</script>

<template>
  <div class="page-view settings-page">
    <section class="workspace-sheet settings-panel">
      <header class="workspace-header">
        <h1>{{ $t('settings.title') }}</h1>
        <v-btn variant="outlined" prepend-icon="mdi-palette-outline" to="/individuation">{{ $t('individuation.title') }}</v-btn>
      </header>
      <v-tabs v-model="active" class="workspace-tabs">
        <v-tab value="base" prepend-icon="mdi-tune-variant">{{ $t('settings.tabs.base') }}</v-tab>
        <v-tab value="resource" prepend-icon="mdi-package-variant-closed">{{ $t('settings.tabs.resource') }}</v-tab>
      </v-tabs>
      <v-window v-model="active" :touch="false">
        <v-window-item value="base"><base-setting /></v-window-item>
        <v-window-item value="resource"><resource-setting /></v-window-item>
      </v-window>
    </section>
  </div>
</template>

<style scoped>
.settings-panel, .settings-page { height: 100%; }
</style>
