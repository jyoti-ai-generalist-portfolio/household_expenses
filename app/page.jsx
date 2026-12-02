'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, Button, Skeleton } from '@/components/ui';
import PageHeader from '@/components/PageHeader';
import ExpenseList from '@/components/ExpenseList';
import { useSession } from '@/components/AppShell';

// Extension point: Sub-Prompts 2–4 add KPI cards and charts here without touching the shell.
export default function DashboardPage() {
  const session = useSession();
  const [rows, setRows] = useState(null);
  useEffect(() => {
    fetch('/api/v1/expenses?limit=5').then((r) => r.json()).then((b) => setRows(b.expenses ?? [])).catch(() => setRows([]));
  }, []);
  const name = session?.member?.display_name;
  return (
    <>
      <PageHeader title={name ? `Hello, ${name}` : 'Dashboard'} subtitle="Your household at a glance." action={<Link href="/expenses"><Button>Add expense</Button></Link>} />
      <Card title="Latest expenses" action={<Link href="/expenses" className="link">See all</Link>}>
        {rows === null ? <Skeleton h={72} /> : <ExpenseList expenses={rows} loading={false} onEdit={() => {}} onDelete={() => {}} />}
      </Card>
    </>
  );
}
