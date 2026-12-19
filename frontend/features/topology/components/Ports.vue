<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue'
import { Cable } from 'lucide-vue-next'
import { pcie, type ResourceUnitData } from '@/shared/resources'
import { useBoard } from '@/app/board'
import ResourceUnit from '@/shared/components/ResourceUnit.vue'
const props = defineProps<{ devices: ResourceUnitData[] }>()
const b = useBoard()
const el = ref<HTMLDivElement>(),
  wire = ref('')
const first = computed(() => props.devices[0])
const hw = computed(() => first.value?.hardware)
const kind = computed(() => (first.value?.group === 'URMA' ? 'UB' : hw.value?.bus ? 'PCIe' : '设备'))

// Draw each fork inside the grid gap, including when the devices wrap to a second row.
function route(root: HTMLElement, terminals: HTMLElement[]) {
  const rect = root.getBoundingClientRect(),
    center = rect.width / 2
  const rows = new Map<number, number[]>()
  for (const element of terminals) {
    const box = element.getBoundingClientRect(),
      y = box.top - rect.top
    rows.set(y, [...(rows.get(y) ?? []), box.left - rect.left + box.width / 2])
  }
  let path = 'M' + center + ' 0V8'
  let i = 0
  for (const [y, points] of rows) {
    const trunk = i === 0 ? center : 4
    const left = i === 0 && rows.size > 1 ? 4 : Math.min(trunk, ...points)
    path += 'M' + left + ' ' + (y - 8) + 'H' + Math.max(trunk, ...points)
    if (i > 0) path += 'M4 8V' + (y - 8)
    for (const x of points) path += 'M' + x + ' ' + (y - 8) + 'V' + y
    i++
  }
  return path
}
const wiring = computed(() => props.devices.map((r) => r.id).join(','))
watchPostEffect((clean) => {
  const root = el.value
  if (!root || !hw.value?.bus || !wiring.value) {
    wire.value = ''
    return
  }
  const terminals = Array.from(root.querySelectorAll<HTMLElement>('.terminal'))
  const draw = () => {
    wire.value = route(root, terminals)
  }
  const observer = new ResizeObserver(draw)
  observer.observe(root)
  terminals.forEach((t) => observer.observe(t))
  draw()
  clean(() => observer.disconnect())
})
</script>
<template>
  <div class="nb-topo-pcie-group">
    <span class="nb-topo-pcie-tag"
      ><Cable :size="14" />{{ kind }} ·
      {{ hw?.bridges?.join(' → ') || (hw?.bus ? '上游未知' : '归属待确认') }}</span
    >
    <div class="nb-topo-devices" ref="el">
      <svg aria-hidden="true" width="100%" height="100%" class="nb-topo-svg-overlay">
        <path :d="wire" class="nb-link-pcie" />
      </svg>
      <div class="terminal" v-for="r in devices" :key="r.id">
        <ResourceUnit :r="r" />
        <button v-if="r.hardware?.bus" class="endpoint nb-num" @click="b.detail(r.serverId, r.id)">
          {{ r.hardware.bus }} {{ pcie(r.hardware) }}
        </button>
      </div>
    </div>
  </div>
</template>
