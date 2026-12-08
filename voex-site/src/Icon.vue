<script setup>
defineProps({ name: { type: String, required: true } })
</script>

<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path v-if="name === 'download'" d="M12 3v12m-4.5-4.5L12 15l4.5-4.5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>
    <path v-else-if="name === 'external'" d="M6 18 18 6M7 6h11v11"/>
    <path v-else-if="name === 'down'" d="M12 4v16m-6-6 6 6 6-6"/>
    <path v-else-if="name === 'up'" d="M12 20V4m-6 6 6-6 6 6"/>
    <path v-else-if="name === 'chevron'" d="m9 6 6 6-6 6"/>
    <path v-else-if="name === 'home'" d="m3 11 9-8 9 8M5 10v10h5v-6h4v6h5V10"/>
    <path v-else-if="name === 'file'" d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h5"/>
    <path v-else-if="name === 'check'" d="m5 12 4 4L19 6"/>
    <path v-else-if="name === 'cursor'" fill="currentColor" stroke-width="1.3" d="m4 3 5.1 17 3.1-7.8 7.8-3.1z"/>
    <path v-else-if="name === 'windows'" fill="currentColor" stroke="none" d="M2 2h9v9H2zm11 0h9v9h-9zM2 13h9v9H2zm11 0h9v9h-9z"/>
  </svg>
</template>
