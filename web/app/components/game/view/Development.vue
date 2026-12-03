<template>
  <UCard title="Development" class="w-full h-full">
    <UForm
      id="dev-form"
      class="flex flex-col gap-4"
      :state="resultsModel"
      @submit="submit"
    >
      <FormFieldNumber
        v-model="resultsModel.nDevelopers"
        label="Developers"
        name="developers"
				:min="0"
      />

      <FormFieldNumber
        v-model="resultsModel.nSupport"
        label="Support employees"
        name="nSupport"
				:min="0"
      />
    </UForm>
    <template #footer>
      <UButton
        type="submit"
        form="dev-form"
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
				nSupport: event.data.nSupport,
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
