<script setup lang="ts">
import { describeStick, type Stick } from '../model/machine'
defineProps<{ sticks: Stick[]; selected: string; memorySelected: boolean }>()
const emit = defineEmits<{ inspect: [key: string] }>()
</script>
<template>
  <div
    class="memory-bank"
    :class="{ 'bank-selected': memorySelected }"
    :style="{ '--sticks': sticks.length }"
  >
    <button
      v-for="s in sticks"
      :key="s.key"
      type="button"
      :title="describeStick(s)"
      :aria-label="describeStick(s)"
      :data-slot="s.module?.label || s.key"
      :data-fit="s.module?.bytes == null ? 'unknown' : s.module.bytes ? 'installed' : 'empty'"
      :aria-pressed="selected === s.key"
      @click="emit('inspect', s.key)"
    >
      <span>{{
        s.key.startsWith('DIMM') ? s.key.slice(4).split('-')[0] : s.module?.label || s.key
      }}</span>
    </button>
  </div>
</template>
