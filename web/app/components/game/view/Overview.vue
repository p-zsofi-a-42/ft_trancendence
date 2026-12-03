<template>
  <div class="flex flex-col gap-4 w-full">
    <div class="grid gap-4" :class="resize ? 'grid-cols-2' : 'grid-cols-4'">
      <GameKpiCard
        label="Capital"
        icon="i-myOwn-wallet"
        :value="formatMoney(results.capital)"
        :delta="
          me?.previous ? results.capital - me.previous.capital : undefined
        "
        :format-delta="(v) => `${formatSigned(v)}€`"
      />
      <GameKpiCard
        label="Customers"
        icon="i-myOwn-users"
        :value="results.customers"
        :delta="
          me?.previous ? results.customers - me.previous.customers : undefined
        "
      />
      <GameKpiCard
        label="Quality"
        icon="i-myOwn-gem"
        :value="results.quality"
        :delta="
          me?.previous ? results.quality - me.previous.quality : undefined
        "
      />
      <GameKpiCard
        label="Valuation"
        icon="i-myOwn-chart-no-axes-combined"
        :value="me ? formatMoney(me.latest.valuation) : '–'"
        :delta="
          me?.previous ? me.latest.valuation - me.previous.valuation : undefined
        "
        :format-delta="(v) => `${formatSigned(v)}€`"
      />
    </div>

    <div class="grid gap-4" :class="resize ? 'grid-cols-1' : 'grid-cols-2'">
      <UCard variant="subtle" class="w-full">
        <template #header>
          <h3 class="font-semibold">Your decisions this round</h3>
        </template>
        <dl class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <template v-for="row in decisions" :key="row.label">
            <dt class="text-text-muted">{{ row.label }}</dt>
            <dd class="text-right font-semibold">{{ row.value }}</dd>
          </template>
        </dl>
        <div class="mt-4 flex flex-col gap-1">
          <div class="flex justify-between text-sm">
            <span class="text-text-muted">Spending when the round closes</span>
            <span :class="overBudget ? 'text-error font-semibold' : ''">
              {{ formatMoney(spending) }} / {{ formatMoney(results.capital) }}
            </span>
          </div>
          <UProgress
            :model-value="Math.min(spending, results.capital)"
            :max="Math.max(results.capital, 1)"
            :color="overBudget ? 'error' : 'primary'"
          />
          <p v-if="overBudget" class="text-xs text-error">
            You cannot afford this. Reduce staff or marketing.
          </p>
        </div>
      </UCard>

      <UCard variant="subtle" class="w-full">
        <template #header>
          <h3 class="font-semibold">Leaderboard</h3>
        </template>
        <p v-if="!ranked.length" class="text-sm text-text-muted">Loading…</p>
        <GameLeaderboard v-else :ranked="ranked" :my-company-id="myCompanyId" />
      </UCard>
    </div>

    <ResultsLineChart
      v-if="myHistory.length > 1"
      title="Your capital per round"
      :labels="labels"
      :series="[
        {
          name: 'Capital',
          color: myColor,
          values: myHistory.map((p) => p.capital),
        },
      ]"
      :y-formatter="formatMoney"
      :height="250"
    />
  </div>
</template>

<script setup lang="ts">
import type { GameStandings, RoundResult } from "#shared/types/game";
import type { RankedCompany } from "~/utils/gameStats";

const props = defineProps<{
  resize: boolean;
  results: RoundResult;
  standings: GameStandings | null;
  ranked: RankedCompany[];
  myCompanyId?: number;
}>();

const me = computed(() => props.ranked.find((c) => c.id === props.myCompanyId));
const myCompany = computed(() =>
  props.standings?.companies.find((c) => c.id === props.myCompanyId),
);
const myHistory = computed(() => myCompany.value?.history ?? []);
const myColor = computed(() => myCompany.value?.color ?? "#f97316");
const labels = computed(() =>
  myHistory.value.map((p) =>
    p.roundIndex === 0 ? "Start" : `R${p.roundIndex}`,
  ),
);

const spending = computed(() => plannedSpending(props.results));
const overBudget = computed(() => spending.value > props.results.capital);

const decisions = computed(() => [
  { label: "Developers", value: props.results.nDevelopers },
  { label: "Sales people", value: props.results.nSalespeople },
  { label: "Support employees", value: props.results.nSupport },
  { label: "Product price", value: formatMoney(props.results.price) },
  { label: "Marketing", value: formatMoney(props.results.marketing) },
]);
</script>
