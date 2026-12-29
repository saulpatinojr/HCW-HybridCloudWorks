/**
 * Every job the site gives an AI, from the server's own list. The words of
 * these prompts are in the site's code, because a wrong change could stop a
 * job, so this part says what each one does and where, and shows no words.
 */
import React from 'react';
import { Bot } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import AdminLink from '@/components/admin/shared/AdminLink';
import CardHeading from '@/components/admin/shared/CardHeading';
import { PartError, PartNote } from './parts';

function Body({ jobs, error, loading, searching }) {
  if (error) return <PartError>The list of jobs could not be read. {error}</PartError>;
  if (loading) return <PartNote>Reading the list of jobs…</PartNote>;
  if (jobs.length === 0) {
    return (
      <PartNote>{searching ? 'None matches the search.' : 'The server lists no job.'}</PartNote>
    );
  }
  return (
    <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 lg:grid-cols-2">
      {jobs.map((job) => (
        <li key={job.id} className="space-y-1 rounded-xl border border-border p-4">
          <h3 className="m-0 text-base font-semibold">{job.label}</h3>
          <PartNote>{job.description}</PartNote>
          <p className="mb-0 text-sm text-muted-foreground">{job.route}</p>
        </li>
      ))}
    </ul>
  );
}

/** @param {{ jobs: Array<object>, error: string, loading: boolean, searching: boolean }} props */
export default function SiteJobs(props) {
  return (
    <Card>
      <CardHeading
        icon={Bot}
        title="Built into the site"
        badge={props.jobs.length > 0 && <Badge variant="secondary">{props.jobs.length}</Badge>}
        actions={
          <AdminLink to="/admin/ai-engine?tab=routing">Choose their models in AI engine</AdminLink>
        }
      >
        The jobs that the site gives an AI by itself or when you press a button. Their prompts are
        in the site&apos;s code and cannot be changed here. You choose the model for each in AI
        engine.
      </CardHeading>
      <CardContent>
        <Body {...props} />
      </CardContent>
    </Card>
  );
}
