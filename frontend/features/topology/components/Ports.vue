<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue'
import { Gpu, Combine } from 'lucide-vue-next'
import { pcie, type ResourceUnitData as Unit } from '@/shared/resources'
import { useBoard } from '@/app/board'
import ResourceUnit from '@/shared/components/ResourceUnit.vue'
import PortGlyph from '@/shared/components/PortGlyph.vue'
import { jackTitle, jacksOf, linkSpeed } from '../model/adapters'
import { percent } from '../model/machine'
const props = defineProps<{ groups: Unit[][]; attached: boolean }>()
const b = useBoard()
const root = ref<HTMLElement>()
const wires = ref<string[]>([])
const hover = ref('')
const devices = computed(() =>
  props.groups.flatMap((group, g) =>
    group.map((r) => {
      const hw = r.hardware
      const gpu = hw && 'load' in hw ? hw : undefined
      const card = b.byUnit.get(r.id)
      const jacks = card ? jacksOf(card, r) : []
      const lead = jacks[0]
      const title = [hw?.bridges?.join(' → '), hw?.bus, hw ? pcie(hw) : ''].filter(Boolean).join(' · ')
      const tag = hw?.bus ? (hw.width ? '×' + hw.width : 'PCIe') : lead?.kind === 'UB' ? 'UB' : ''
      return {
        r,
        g,
        gpu,
        jacks,
        title,
        tag,
        label: lead?.pin ? card?.label : r.label,
        note: gpu
          ? r.spec
          : lead?.pin
            ? ''
            : lead?.rate
              ? linkSpeed(lead.rate)
              : hw && 'state' in hw && hw.interface !== r.label
                ? hw.interface
                : '',
        active: b.keys.includes(r.id),
      }
    }),
  ),
)
const shape = computed(() => JSON.stringify(props.groups.map((group) => group.map((r) => r.id))))
// A common upstream bridge gets one trunk. Draw from the centre of the NUMA
// node to real terminal centres so wrapped text and bookings keep their anchors.
watchPostEffect((clean) => {
  const panel = root.value
  if (!panel || !props.attached || !shape.value) return
  const slots = [...panel.querySelectorAll<HTMLElement>('.terminal')]
  const draw = () => {
    const bounds = panel.getBoundingClientRect()
    const center = bounds.height / 2
    const points = slots.map((node) => {
      const box = node.getBoundingClientRect()
      return {
        branch: node.dataset.branch,
        x: box.left - bounds.left,
        y: box.top - bounds.top + box.height / 2,
      }
    })
    wires.value = points.map(({ branch, x, y }) => {
      const peers = points.filter((p) => p.branch === branch)
      const mid = peers.reduce((n, p) => n + p.y, 0) / peers.length
      const split = x * 0.29
      return (
        'M0 ' +
        center +
        ' C' +
        x * 0.16 +
        ' ' +
        center +
        ' ' +
        x * 0.1 +
        ' ' +
        mid +
        ' ' +
        split +
        ' ' +
        mid +
        ' C' +
        x * 0.46 +
        ' ' +
        mid +
        ' ' +
        x * 0.32 +
        ' ' +
        y +
        ' ' +
        x * 0.57 +
        ' ' +
        y +
        ' H' +
        x
      )
    })
  }
  const observer = new ResizeObserver(draw)
  observer.observe(panel)
  slots.forEach((t) => observer.observe(t))
  draw()
  clean(() => observer.disconnect())
})
</script>
<template>
  <div class="logic-ports" ref="root">
    <svg v-if="attached" aria-hidden="true" width="100%" height="100%" class="logic-wires">
      <path
        v-for="({ r, active }, i) in devices"
        :key="r.id"
        :d="wires[i]"
        :data-group="r.group"
        :class="{
          'nb-link-pcie': r.hardware?.bus,
          'nb-link-affinity': !r.hardware?.bus,
          traced: active || hover === r.id,
        }"
      />
    </svg>
    <div
      class="terminal"
      v-for="{ r, g, gpu, jacks, title, tag, label, note } in devices"
      :key="r.id"
      :data-branch="g"
      @pointerenter="hover = r.id"
      @pointerleave="hover = ''"
    >
      <button
        v-if="attached && tag"
        class="bus-tag"
        :title="title || label"
        @click="b.detail(r.serverId, r.id)"
      >
        {{ tag }}
      </button>
      <ResourceUnit :r="r" compact>
        <span class="logic-unit">
          <Gpu v-if="gpu" :size="21" />
          <PortGlyph
            v-else-if="jacks.length === 1 && jacks[0]"
            :kind="jacks[0].kind"
            :state="jacks[0].state"
          />
          <Combine v-else-if="!jacks.length" :size="17" />
          <span class="logic-spec"
            ><b>{{ label }}</b
            ><small v-if="note">{{ note }}</small></span
          >
          <b class="gpu-value" v-if="gpu">{{ percent(gpu.load) }}</b>
          <span v-else-if="jacks.length > 1" class="socket-group">
            <span v-for="j in jacks" :key="j.key" class="socket-value" :title="jackTitle(j)">
              <PortGlyph :kind="j.kind" :state="j.state" /><small>{{ j.name }}</small>
            </span>
          </span>
        </span>
      </ResourceUnit>
    </div>
  </div>
</template>
