import errorDetails from '../ui/errorDetails'

export default function startupError(caught: unknown) {
  return errorDetails(caught, 'Could not open your data.')
}
