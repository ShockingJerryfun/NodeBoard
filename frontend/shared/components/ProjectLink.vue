<script setup lang="ts">
import { Github } from 'lucide-vue-next'

const repository = 'https://github.com/ShockingJerryfun/NodeBoard'
</script>

<template>
  <a
    class="project-link"
    :href="repository"
    target="_blank"
    rel="noopener noreferrer"
    :title="repository"
    aria-label="NodeBoard 的 GitHub 项目（在新标签页打开）"
  >
    <Github :size="16" aria-hidden="true" />
  </a>
</template>
