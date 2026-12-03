<template>
  <div class="flex flex-col gap-6 h-full overflow-auto">
    <p v-if="error">Could not load the statistics.</p>
    <p v-else-if="!stats?.rounds.length">
      {{ pending ? "Loading statistics…" : "No completed rounds yet." }}
    </p>
    <template v-else>
      <section v-for="dept in departments" :key="dept.title">
        <h2 class="mb-2 text-xl font-bold">{{ dept.title }}</h2>
        <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <ResultsLineChart
            v-for="kpi in dept.kpis"
            :key="kpi.key"
            :title="kpi.label"
            :labels="labels"
            :series="[{ name: kpi.label, color: stats.color, values: valuesFor(kpi.key) }]"
            :y-formatter="kpi.currency ? formatEuro : undefined"
            :height="220"
          />
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { GameStats, RoundStats } from "#shared/types/game";

const props = defineProps<{ code: string; currentRound: number }>();

type Kpi = { key: keyof Omit<RoundStats, "roundIndex">; label: string; currency?: boolean };

const departments: { title: string; kpis: Kpi[] }[] = [
  {
    title: "Sales",
    kpis: [
      { key: "customers", label: "Customers" },
      { key: "netCustomers", label: "Net customer change" },
      { key: "marketing", label: "Marketing spend", currency: true },
      { key: "nSalespeople", label: "Salespeople" },
    ],
  },
  {
    title: "Development",
    kpis: [
      { key: "quality", label: "Quality" },
      { key: "nDevelopers", label: "Developers" },
      { key: "nSupport", label: "Support employees" },
    ],
  },
  {
    title: "Finance",
    kpis: [
      { key: "capital", label: "Capital", currency: true },
      { key: "profit", label: "Profit", currency: true },
      { key: "revenue", label: "Revenue", currency: true },
      { key: "price", label: "Product price", currency: true },
      { key: "valuation", label: "Valuation", currency: true },
    ],
  },
];

const { data: stats, error, pending, refresh } = useFetch<GameStats>(
  () => `/api/game/${props.code}/stats`,
);

// A new round means the previous one just completed
watch(() => props.currentRound, () => refresh());

const labels = computed(() =>
  (stats.value?.rounds ?? []).map((r) => `R${r.roundIndex + 1}`),
);

const valuesFor = (key: Kpi["key"]) =>
  (stats.value?.rounds ?? []).map((r) => r[key]);

const formatEuro = (value: number) => `${value.toLocaleString()}€`;
</script>
