import { DefaultTemplate } from '@payloadcms/next/templates'
import type { AdminViewServerProps } from 'payload'
import { accessForAdminRoute } from '@/access/serverAccess'
import { hasDepartment } from '@/access/resolve'
import { redirect } from 'next/navigation'

import { CalendarEventEditorView } from '@/components/CalendarEventEditor'

const EditEventRoute = async ({ initPageResult, params, searchParams }: AdminViewServerProps) => {
  const user = initPageResult.req.user
  if (!user) redirect('/admin/login')
  const access = await accessForAdminRoute(initPageResult)
  const canEdit = !!access && hasDepartment(access, 'events')
  if (!canEdit && !searchParams?.id) redirect('/admin/calendar')
  return (
    <DefaultTemplate i18n={initPageResult.req.i18n} locale={initPageResult.locale} params={params} payload={initPageResult.req.payload} permissions={initPageResult.permissions} req={initPageResult.req} searchParams={searchParams} user={user} viewActions={[]} visibleEntities={initPageResult.visibleEntities}>
      <CalendarEventEditorView key={String(searchParams?.id)} canEdit={canEdit} />
    </DefaultTemplate>
  )
}
export default EditEventRoute
