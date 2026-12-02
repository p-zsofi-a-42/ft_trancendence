<template>
  <UCard title="Finance" class="w-full h-full">
    <UForm
      id="fin-form"
      class="flex flex-col gap-4"
      :state="resultsModel"
      @submit="submit"
    >
      <FormFieldNumber
        v-model="resultsModel.price"
        label="Product price"
				:min="1"
				:max="10000"
        name="price"
				:step="10"
      />
    </UForm>
    <template #footer>
      <UButton
        type="submit"
        form="fin-form"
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
				price: event.data.price,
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
