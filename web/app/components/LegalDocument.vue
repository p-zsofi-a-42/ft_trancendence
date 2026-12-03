<script setup lang="ts">
import { parseLegalDocument } from "~/utils/legalDocument";

const props = defineProps<{
  source: string;
}>();

const sections = computed(() => parseLegalDocument(props.source));
</script>

<template>
  <UContainer class="w-full max-w-4xl py-8">
    <UCard :ui="{ root: 'text-text' }">
      <article class="legal-document">
        <template v-for="(block, index) in sections" :key="index">
          <h1 v-if="block.type === 'heading' && block.level === 1">
            {{ block.text }}
          </h1>
          <h2 v-else-if="block.type === 'heading' && block.level === 2">
            {{ block.text }}
          </h2>
          <h3 v-else-if="block.type === 'heading' && block.level === 3">
            {{ block.text }}
          </h3>
          <p v-else-if="block.type === 'paragraph'">{{ block.text }}</p>
          <p v-else-if="block.type === 'label'">
            <strong>{{ block.label }}</strong>
            <template v-if="block.text">{{ " " }}{{ block.text }}</template>
          </p>
          <ul v-else-if="block.type === 'list'">
            <li v-for="item in block.items" :key="item">{{ item }}</li>
          </ul>
          <div v-else-if="block.type === 'table'" class="legal-table-wrapper">
            <table>
              <thead>
                <tr>
                  <th v-for="header in block.headers" :key="header">
                    {{ header }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, rowIndex) in block.rows" :key="rowIndex">
                  <td v-for="(cell, cellIndex) in row" :key="cellIndex">
                    {{ cell }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </article>
    </UCard>
  </UContainer>
</template>

<style scoped>
.legal-document {
  overflow-wrap: anywhere;
}

.legal-document h1 {
  margin-bottom: 1.25rem;
  font-size: 2rem;
  line-height: 1.2;
}

.legal-document h2 {
  margin: 2rem 0 0.75rem;
  font-size: 1.35rem;
  line-height: 1.3;
}

.legal-document h3 {
  margin: 1.25rem 0 0.5rem;
  font-size: 1.1rem;
}

.legal-document p,
.legal-document li {
  font-size: 0.95rem;
  line-height: 1.65;
}

.legal-document p {
  margin: 0.65rem 0;
}

.legal-document ul {
  margin: 0.5rem 0 1rem;
  padding-left: 1.5rem;
  list-style: disc;
}

.legal-table-wrapper {
  max-width: 100%;
  margin: 1rem 0;
  overflow-x: auto;
}

.legal-table-wrapper table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}

.legal-table-wrapper th,
.legal-table-wrapper td {
  border: 1px solid var(--color-border);
  padding: 0.65rem;
  text-align: left;
  vertical-align: top;
}
</style>
