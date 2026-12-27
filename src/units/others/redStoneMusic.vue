<script setup lang="ts">
import {useI18n} from "vue-i18n";

const { t: $t } = useI18n()

</script>

<template>
  <section class="ui-empty music-placeholder">
    <div class="music-icon"><v-icon icon="mdi-music-note-outline" size="38" /></div>
    <h2 class="ui-heading">{{ $t('others.tabs.redstoneMusic') }}</h2>
    <p>{{ $t('desktop.comingLater') }}</p>
  </section>
</template>

<style scoped>
.music-placeholder { height: 100%; gap: 8px; }
.music-placeholder h2 { color: var(--ui-ink); }
.music-icon { display: grid; place-items: center; width: 72px; height: 72px; color: var(--ui-accent); background: var(--ui-tint); border-radius: 20px; margin-bottom: 10px; }
</style>
