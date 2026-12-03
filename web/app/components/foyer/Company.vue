<template>
  <USplitter
    :items="companyViewItems"
    :ui="{
      root: 'w-full h-full min-h-0',
      panel: 'h-full min-h-0 p-0 justify-center',
    }"
  >
    <template #list>
      <FoyerCompanyList
        :companies="companiesModel"
        :players="props.players"
        :capacity="props.capacity"
        :ready-count="readyCount"
      />
    </template>
    <template #config>
      <FoyerCompanyConfig
        :companies="companiesModel"
        :user-id="props.userId"
        @save="emit('save', $event)"
      />
    </template>
  </USplitter>
</template>

<script setup lang="ts">
import type { SplitterItem } from "@nuxt/ui";
import type { Company, CompanyConfig } from "#shared/types/game";

const props = defineProps<{
  ownerId: string | number;
  userId?: string | number;
  isGameOwner: boolean;
  players: Player[];
  capacity: number;
  readyCount: number;
}>();

const companiesModel = defineModel<Company[]>({
  required: true,
});

const companyViewItems: SplitterItem[] = [
  {
    slot: "list",
    minSize: 30,
    defaultSize: 50,
  },
  {
    slot: "config",
    minSize: 30,
    defaultSize: 50,
  },
];

const emit = defineEmits<{
  save: [config: CompanyConfig];
  start: [];
}>();
</script>
