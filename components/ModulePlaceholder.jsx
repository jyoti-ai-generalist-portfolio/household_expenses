import { Card, EmptyState } from '@/components/ui';
import PageHeader from '@/components/PageHeader';
import { Hammer } from 'lucide-react';

// Extension point: Sub-Prompts 2–4 replace the page that renders this, reusing the shell untouched.
export default function ModulePlaceholder({ title, subtitle, note }) {
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <Card><EmptyState icon={Hammer} title="This module is next in the build">{note}</EmptyState></Card>
    </>
  );
}
