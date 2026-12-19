<script setup lang="ts">
defineProps<{ physical: boolean }>()
</script>
<template>
  <svg
    class="board-surface"
    viewBox="0 0 1200 756"
    preserveAspectRatio="none"
    aria-hidden="true"
    fill="none"
  >
    <g v-for="side in [0, 1]" :key="side" :transform="side ? 'translate(1200) scale(-1 1)' : ''">
      <g v-if="physical" stroke="#98d7ca" opacity=".36" stroke-width="2">
        <path
          v-for="i in 10"
          :key="i"
          :d="
            'M' +
            (35 + i * 7) +
            ' 154v' +
            (31 + i * 4) +
            'l46 46h100 M' +
            (350 + i * 8) +
            ' 588v' +
            (44 - i * 3) +
            'l46 46h125 M' +
            (410 + i * 6) +
            ' 132v' +
            (35 + i * 4) +
            'l-45 45v63'
          "
        />
        <path
          v-for="i in 8"
          :key="'x' + i"
          :d="
            'M' +
            (110 + i * 6) +
            ' 573v' +
            (40 - i * 3) +
            'l45 45h108 M' +
            (250 + i * 5) +
            ' 695v-19l-26-26v-76'
          "
        />
      </g>
      <g v-if="physical">
        <g v-for="x in [208, 462]" :key="x">
          <rect :x="x" y="659" width="75" height="30" rx="4" fill="#102f31" stroke="#6a9f94" />
          <path
            v-for="j in 8"
            :key="j"
            :d="'M' + (x + j * 8.3) + ' 667v14'"
            stroke="#e6be75"
            stroke-width="3"
          />
        </g>
        <g v-for="i in 12" :key="i">
          <rect :x="40 + i * 11" y="665" width="7" height="18" rx="2" fill="#bad1bd" opacity=".7" />
          <rect :x="224 + i * 12" y="186" width="8" height="16" rx="1" fill="#c4ded6" opacity=".64" />
        </g>
      </g>
      <g v-for="y in [18, 732]" :key="y">
        <circle cx="18" :cy="y" r="9" fill="#cbb989" stroke="#ecdaa2" stroke-width="2" />
        <circle cx="18" :cy="y" r="4.5" fill="#132d30" />
      </g>
    </g>
  </svg>
</template>
