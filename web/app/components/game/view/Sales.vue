<template>
  <UCard title="Sales" class="w-full h-full">
    <UForm
      id="sales-form"
      class="flex flex-col gap-4"
      :state="resultsModel"
      @submit="submit"
    >
      <FormFieldNumber
        v-model="resultsModel.marketing"
        label="Marketing"
        name="marketing"
				:min="0"
				:max="50_000"
        :step="1_000"
      />

      <FormFieldNumber
        v-model="resultsModel.nSalespeople"
        label="Sales people"
        name="nSalespeople"
				:min="0"
      />
    </UForm>
    <template #footer>
      <UButton
        type="submit"
        form="sales-form"
        variant="foyer"
        size="xl"
      >
        Save
      </UButton>
    </template>
	</UCard>
</template>

<script setup lang="ts">

const toast = useToast();
const resultsModel = defineModel<RoundResults>({
  required: true,
});

async function submit(event) {
  try {
		console.log(`event.data: ${JSON.stringify(event.data)}`)
		const updated = await $fetch<Game>(`/api/game/rounds/${resultsModel.value.id}/${resultsModel.value.gameId}/results`, {
      method: "PATCH",
			body: {
				marketing: event.data.marketing,
				nSalespeople: event.data.nSalespeople,
			},
    });

		
    resultsModel.value = updated;
  } catch (error) {
    toast.add({
      title: "Could not update",
      description: getApiErrorMessage(error, "Failed to save round results."),
      color: "error",
    });
  }
}

</script>
