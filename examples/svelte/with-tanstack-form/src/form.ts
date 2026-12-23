import { createFormCreator } from '@tanstack/svelte-form'
import FormStateIndicator from './FormStateIndicator.svelte'
import NumberField from './NumberField.svelte'
import SelectField from './SelectField.svelte'
import SubmitButton from './SubmitButton.svelte'
import TextField from './TextField.svelte'

export const { createAppForm } = createFormCreator({
  fieldComponents: {
    TextField,
    NumberField,
    SelectField,
  },
  formComponents: {
    SubmitButton,
    FormStateIndicator,
  },
})
