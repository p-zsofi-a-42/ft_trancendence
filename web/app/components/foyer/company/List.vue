<template>
  <UCard
    title="List of Companies"
    variant="foyer"
    :ui="{
      root: 'flex h-full flex-col',
      header: 'border-b-2 border-border-accented',
      body: 'flex flex-1 flex-col gap-2',
      footer: 'flex flex-col mx-auto',
    }"
  >
    <CustomCompanyList
      :companies="props.companies"
      :players="props.players"
      :capacity="props.capacity"
    />
  </UCard>
</template>

<script setup lang="ts">
import type { Company } from "#shared/types/game";

const props = defineProps<{
  companies: Company[];
  players: Player[];
  capacity: number;
}>();
</script>
