<template>
  <UCard title="Sales" class="w-full h-full">
    <UForm
      id="sales-form"
      class="flex flex-col gap-4"
      :state="resultsModel"
      @submit="submit"
    >
      <FormFieldNumber
        v-model="resultsModel.nDevelopers"
        label="Developer"
        name="nDeveloper"
      />

      <FormFieldNumber
        v-model="resultsModel.nSalespeople"
        label="Sales people"
        name="nSalespeople"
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
				nDevelopers: event.data.nDevelopers,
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
