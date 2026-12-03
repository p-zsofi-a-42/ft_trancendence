<template>
  <div class="flex py-2">
    <UButton
      label="Leave"
      variant="foyer"
      size="xl"
      class="bg-fancy-dark"
      @click="emit('leave')"
    />

    <div v-if="props.hasNext" class="ml-auto flex h-full gap-2">
      <UButton
        label="Back"
        class="bg-fancy-dark disabled:opacity-0 hover:bg-fancy-dark/50 w-16"
        size="xl"
        variant="foyer"
        :disabled="!props.hasPrev"
        @click="emit('back')"
      />
      <UButton
        :label="props.primaryLabel"
        class="disabled:opacity-0 w-24"
        size="xl"
        variant="foyer"
        :disabled="props.primaryDisabled"
        @click="emit('primary')"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  hasNext: boolean;
  hasPrev: boolean;
  primaryLabel: string;
  primaryDisabled: boolean;
}>();

const emit = defineEmits<{
  leave: [];
  back: [];
  primary: [];
}>();
</script>
