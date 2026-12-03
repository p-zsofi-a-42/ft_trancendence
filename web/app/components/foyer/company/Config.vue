<template>
  <UCard
    title="Company Configuration"
    variant="foyer"
    :ui="{
      root: 'flex h-full flex-col',
      header: 'border-b-2 border-border-accented',
      body: 'flex flex-1 flex-col gap-2',
      footer: 'flex flex-col mx-auto',
    }"
  >
    <UForm
      id="foyer-company-form"
      :state="companyForm"
      :schema="companySchema"
      @submit="submit"
      class="flex flex-col gap-4"
    >
      <FormFieldString
        v-model="companyForm.name"
        label="Name"
        name="name"
        required
      />
      <FormFieldColor
        v-model="companyForm.color"
        label="Company color"
        name="color"
        :colors="colors"
      />
    </UForm>
    <template #footer>
      <UButton
        label="Save"
        type="submit"
        form="foyer-company-form"
        variant="foyer"
        size="xl"
        :disabled="!hasChanges"
      />
    </template>
  </UCard>
</template>

<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as z from "zod";
import type { Company, CompanyColor, CompanyConfig } from "#shared/types/game";
import { COMPANY_COLOR_HEX } from "#shared/types/game";

const colors = ["red", "blue", "green", "yellow", "purple"] as const;

const props = defineProps<{
  companies: Company[];
  userId: string | number | undefined;
}>();

const userCompany = computed(() =>
  props.companies.find(
    (company) => String(company.userId) === String(props.userId),
  ),
);

// Save Button Section Start
type CompanyConfigDraft = {
  name: string;
  color: CompanyColor | undefined;
};

function colorNameFromHex(hex: string): CompanyColor | undefined {
  return colors.find(
    (color) => COMPANY_COLOR_HEX[color].toLowerCase() === hex.toLowerCase(),
  );
}

function toDraft(company: Company): CompanyConfigDraft {
  return {
    name: company.name,
    color: colorNameFromHex(company.color),
  };
}

const emit = defineEmits<{
  save: [config: CompanyConfig];
}>();

const initialCompany = userCompany.value;
const initialDraft: CompanyConfigDraft = initialCompany
  ? toDraft(initialCompany)
  : { name: "", color: undefined };

const companyForm = reactive<CompanyConfigDraft>({ ...initialDraft });
const savedConfig = ref<CompanyConfigDraft>({ ...initialDraft });

watch(userCompany, (company) => {
  if (!company) return;

  const draft = toDraft(company);
  Object.assign(companyForm, draft);
  savedConfig.value = { ...draft };
});

const hasChanges = computed(
  () =>
    companyForm.name !== savedConfig.value.name ||
    companyForm.color !== savedConfig.value.color,
);

async function submit(event: FormSubmitEvent<z.infer<typeof companySchema>>) {
  emit("save", event.data);
}
// Save Button Section End

const companySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Required")
    .max(20, "Must be under 20 characters"),
  color: z.enum(colors, { error: "Select a company color" }),
});
</script>
