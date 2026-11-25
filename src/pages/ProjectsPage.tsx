import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, ClipboardList, Plus, Trash2, UserPlus, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { requireWorldUser } from "../lib/worldAccess";
import { usePreferences } from "../components/PreferencesProvider";
import { useT } from "../i18n";
import { ModalFocusRoot } from "../components/ModalFocusRoot";
import { AppBreadcrumb } from "../components/AppBreadcrumb";
import "../styles/projects.css";

type Project = { id: string; name: string; brief: string; due_date: string | null; created_by: string; created_at: string };
type Member = { project_id: string; user_id: string; role: "lead" | "member"; nickname: string; avatar_id: number };
type Task = { id: string; project_id: string; title: string; definition_of_done: string; status: string; assignee_id: string | null; final_estimate: string | null; estimates_revealed: boolean; work_started_at: string | null; review_submitted_at: string | null; completed_at: string | null; created_by: string };
type Estimate = { task_id: string; user_id: string; estimate: string };
type VoteStatus = { task_id: string; user_id: string; nickname: string; avatar_id: number; has_submitted: boolean };
type Friend = { other_user_id: string; nickname: string; avatar_id: number; status: string };
const ESTIMATES = ["30m", "1h", "2h", "4h", "8h", "16h+"];
const TASK_LANES = [
  { id: "planning", title: "Plan & estimate", description: "Collect locked estimates, then let the owner assign the work.", statuses: ["estimating", "assignment"] },
  { id: "in_progress", title: "Work in progress", description: "The assignee is working toward the agreed definition of done.", statuses: ["in_progress"] },
  { id: "review", title: "Owner review", description: "Submitted work is waiting for approval or feedback.", statuses: ["review"] },
  { id: "done", title: "Completed", description: "Approved tasks are closed.", statuses: ["done"] },
];
const TASK_STEPS = [
  { status: "estimating", label: "Estimate" },
  { status: "assignment", label: "Assign" },
  { status: "in_progress", label: "Work" },
  { status: "review", label: "Review" },
  { status: "done", label: "Done" },
];
const WORKFLOW_STATUSES = new Set(TASK_STEPS.map(step => step.status));

export default function ProjectsPage() {
  const navigate = useNavigate();
  const { projectId } = useParams();
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const [userId, setUserId] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [voteStatuses, setVoteStatuses] = useState<Record<string, VoteStatus[]>>({});
  const [friends, setFriends] = useState<Friend[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [taskSaving, setTaskSaving] = useState(false);
  const [taskWorkflowReady, setTaskWorkflowReady] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteFriendId, setInviteFriendId] = useState("");
  const [assignmentChoices, setAssignmentChoices] = useState<Record<string, { userId: string; estimate: string }>>({});
  const [estimateEdits, setEstimateEdits] = useState<Record<string, string>>({});
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState("");
  const [voteDrafts, setVoteDrafts] = useState<Record<string, string>>({});
  const [showCreate, setShowCreate] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [brief, setBrief] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [definition, setDefinition] = useState("");

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setError("");
    const user = await requireWorldUser(navigate);
    if (!user) return;
    setUserId(user.id);
    if (!projectId) {
      const { data, error: fetchError } = await supabase.from("project_rooms").select("*").order("created_at", { ascending: false });
      if (fetchError) setError("Project Rooms need their database setup. Apply migration 202611210001, then refresh this page.");
      setProjects((data ?? []) as Project[]); setLoading(false); return;
    }
    const [{ data: projectRow, error: projectError }, { data: memberRows, error: memberError }, { data: taskRows, error: taskError }, { data: friendshipRows, error: friendshipError }, { data: voteRows, error: voteError }] = await Promise.all([
      supabase.from("project_rooms").select("*").eq("id", projectId).maybeSingle(),
      supabase.rpc("get_project_room_members", { p_project_id: projectId }),
      supabase.from("project_tasks").select("*").eq("project_id", projectId).order("created_at"),
      supabase.rpc("get_my_friendships"),
      supabase.rpc("get_project_task_vote_status", { p_project_id: projectId }),
    ]);
    if (projectError || memberError || taskError || voteError || !projectRow) { setError(projectError?.message ?? memberError?.message ?? taskError?.message ?? voteError?.message ?? "This project could not be opened."); setLoading(false); return; }
    const rawMembers = (memberRows ?? []) as Array<{ user_id: string; role: "lead" | "member"; nickname: string; avatar_id: number }>;
    const rawTasks = (taskRows ?? []) as Task[];
    const unsupportedTask = rawTasks.find(task => !WORKFLOW_STATUSES.has(task.status));
    setTaskWorkflowReady(!unsupportedTask);
    if (unsupportedTask) {
      setError(`A task was saved with the old “${unsupportedTask.status}” status. Apply migration 202611210003 to enable the ordered task workflow.`);
    }
    setProject(projectRow as Project);
    setMembers(rawMembers.map(m => ({ ...m, project_id: projectId })));
    setTasks(rawTasks);
    const { data: estimateRows } = rawTasks.length ? await supabase.from("project_task_estimates").select("task_id,user_id,estimate").in("task_id", rawTasks.map(t => t.id)) : { data: [] };
    setEstimates((estimateRows ?? []) as Estimate[]);
    const nextVoteStatuses: Record<string, VoteStatus[]> = {};
    for (const vote of (voteRows ?? []) as VoteStatus[]) (nextVoteStatuses[vote.task_id] ??= []).push(vote);
    setVoteStatuses(nextVoteStatuses);
    setFriends(((friendshipRows ?? []) as Friend[]).filter(f => f.status === "accepted"));
    if (friendshipError) setError(`Could not load your friends: ${friendshipError.message}`);
    setLoading(false);
  }, [navigate, projectId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    setInviteOpen(false);
    setInviteFriendId("");
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    const channel = supabase.channel(`project-room-live:${projectId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "project_room_members", filter: `project_id=eq.${projectId}` }, () => void load(false))
      .on("postgres_changes", { event: "*", schema: "public", table: "project_tasks", filter: `project_id=eq.${projectId}` }, () => void load(false))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [projectId, load]);

  async function act(rpc: string, args: Record<string, unknown>, success?: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true); setError(""); setNotice("");
    let timedOut = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const request = supabase.rpc(rpc, args);
    try {
      const { error: actionError } = await Promise.race([
        request,
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => {
            timedOut = true;
            reject(new Error("Supabase did not respond within 20 seconds. Refresh the board and check whether the task appeared before trying again."));
          }, 20_000);
        }),
      ]);
      if (actionError) throw new Error(actionError.message);
      if (success) setNotice(success);
      void load(false).catch(refreshError => {
        setError(`Action completed, but the board could not refresh: ${refreshError instanceof Error ? refreshError.message : "Please refresh the page."}`);
      });
      return true;
    } catch (actionError) {
      if (timedOut) {
        void Promise.resolve(request).then(({ error: lateError }) => {
          if (!lateError) void load(false);
        }).catch(() => undefined);
      }
      setError(actionError instanceof Error ? actionError.message : "The action could not be completed. Check your connection and try again.");
      return false;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      setBusy(false);
    }
  }

  async function sendProjectInvite() {
    if (!projectId || !inviteFriendId || inviteBusy) {
      if (!inviteFriendId) setError("Choose a friend from the list, then press Invite.");
      return;
    }
    setInviteBusy(true); setError(""); setNotice("");
    const { error: inviteError } = await supabase.rpc("invite_project_room_member", {
      p_project_id: projectId, p_user_id: inviteFriendId,
    });
    if (inviteError) setError(`Invitation was not sent: ${inviteError.message}`);
    else {
      const invitedName = friends.find(friend => friend.other_user_id === inviteFriendId)?.nickname ?? "your friend";
      setNotice(`Invitation sent to ${invitedName}. They can accept it from Notifications on their home screen.`);
      setInviteFriendId("");
    }
    setInviteBusy(false);
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const name = projectName.trim();
    const request = supabase.rpc("create_project_room", {
      p_name: name,
      p_brief: brief.trim(),
      p_due_date: dueDate || null,
    });
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const { data, error: createError } = await Promise.race([
        request,
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => {
            reject(new Error("Create timed out. If the project appears in the list, open it from there."));
          }, 15_000);
        }),
      ]);
      if (createError) throw new Error(createError.message);
      const newId = typeof data === "string" ? data : data != null ? String(data) : "";
      if (!newId) throw new Error("Project could not be created.");
      setShowCreate(false);
      setProjectName("");
      setBrief("");
      setDueDate("");
      navigate(`/projects/${newId}`);
    } catch (createFailure) {
      // RPC may have committed before the client saw a response — recover by name.
      const { data: existing } = await supabase
        .from("project_rooms")
        .select("id")
        .eq("name", name)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existing?.id) {
        setShowCreate(false);
        setProjectName("");
        setBrief("");
        setDueDate("");
        navigate(`/projects/${existing.id}`);
        return;
      }
      setError(createFailure instanceof Error ? createFailure.message : "Project could not be created.");
      void Promise.resolve(request).then(({ data: lateData, error: lateError }) => {
        if (!lateError && lateData) {
          const lateId = typeof lateData === "string" ? lateData : String(lateData);
          navigate(`/projects/${lateId}`);
        }
      }).catch(() => undefined);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      setBusy(false);
    }
  }

  async function deleteProjectConfirmed() {
    if (!projectToDelete || busy) return;
    if (deleteConfirmName.trim() !== projectToDelete.name) return;
    const item = projectToDelete;
    const deleted = await act("delete_project_room", { p_project_id: item.id }, `“${item.name}” was deleted.`);
    if (deleted) {
      setProjects(current => current.filter(projectItem => projectItem.id !== item.id));
      setProjectToDelete(null);
      setDeleteConfirmName("");
    }
  }

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lead || taskSaving || busy) return;
    setTaskSaving(true);
    try {
      if (await act("create_project_task", { p_project_id: projectId, p_title: taskTitle.trim(), p_definition: definition.trim() }, "Task created. Your team can now estimate it.")) {
        setTaskTitle(""); setDefinition("");
      }
    } finally {
      setTaskSaving(false);
    }
  }

  const lead = members.some(m => m.user_id === userId && m.role === "lead");
  const renderTaskCard = (task: Task) => {
    const taskEstimates = estimates.filter(e => e.task_id === task.id);
    const myEstimate = taskEstimates.find(e => e.user_id === userId)?.estimate;
    const taskVotes = voteStatuses[task.id] ?? [];
    const submittedCount = taskVotes.filter(vote => vote.has_submitted).length;
    const allMembersVoted = members.length > 0 && submittedCount === members.length;
    const assignee = members.find(member => member.user_id === task.assignee_id);
    const currentStep = TASK_STEPS.findIndex(step => step.status === task.status);

    return <article className="sw-project-task" key={task.id}>
      <header className="sw-project-task-heading"><div><span className="sw-project-eyebrow">{TASK_STEPS[currentStep]?.label ?? "Task"}</span><h3>{task.title}</h3></div><div className="sw-project-task-badges">{task.assignee_id && <strong className="sw-project-assignee-chip">Assigned: {assignee?.nickname ?? "Team member"}{task.assignee_id === userId ? " (you)" : ""}</strong>}{task.final_estimate && <strong className="sw-project-effort-chip">{task.final_estimate}</strong>}</div></header>
      {task.definition_of_done && <p>{task.definition_of_done}</p>}
      <ol className="sw-project-task-steps" aria-label={`Progress for ${task.title}`}>
        {TASK_STEPS.map((step, index) => <li key={step.status} className={index < currentStep ? "complete" : index === currentStep ? "current" : "upcoming"}>
          <span>{index < currentStep ? <Check size={13}/> : index + 1}</span><small>{step.label}</small>
        </li>)}
      </ol>

      {task.status === "estimating" && <section className="sw-project-vote-panel" aria-label="Team estimate status">
        <div className="sw-project-vote-summary"><strong>{submittedCount} of {members.length} estimates submitted</strong><span>Votes are private and lock when submitted.</span></div>
        <ul className="sw-project-voter-list">{taskVotes.map(vote => <li key={vote.user_id}>
          <img src={`/assets/avatars/portrait-${vote.avatar_id}.png`} alt=""/>
          <span>{vote.nickname}{vote.user_id === userId ? " (you)" : ""}</span>
          <strong className={vote.has_submitted ? "submitted" : "waiting"}>{vote.has_submitted ? "Submitted" : "Waiting"}</strong>
        </li>)}</ul>
        {myEstimate ? <div className="sw-project-vote-locked"><Check size={15}/><span>Your estimate <strong>{myEstimate}</strong> is submitted and locked.</span></div> : <div className="sw-project-vote-submit">
          <label htmlFor={`estimate-${task.id}`}>Your effort estimate</label>
          <select id={`estimate-${task.id}`} value={voteDrafts[task.id] ?? ""} onChange={event => setVoteDrafts(current => ({ ...current, [task.id]: event.target.value }))}>
            <option value="">Choose an estimate…</option>{ESTIMATES.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
          <button type="button" className="sw-project-secondary" disabled={busy || !voteDrafts[task.id]} onClick={() => void act("submit_project_task_estimate", { p_task_id: task.id, p_estimate: voteDrafts[task.id] }, "Estimate submitted and locked.")}>Submit estimate</button>
        </div>}
        {lead && <div className="sw-project-next-step">
          <span>{allMembersVoted ? "Everyone has voted. Review the results when you’re ready." : `Next step unlocks after ${members.length - submittedCount} more ${members.length - submittedCount === 1 ? "vote" : "votes"}.`}</span>
          <button type="button" className="sw-project-primary" disabled={busy || !allMembersVoted} onClick={() => void act("reveal_project_task_estimates", { p_task_id: task.id, p_final_estimate: null }, "Votes revealed. Set the agreed effort and assign an owner to start work.")}>Reveal votes &amp; continue</button>
        </div>}
        {!lead && allMembersVoted && <p className="sw-project-waiting-owner">All votes are in. The Project Owner will reveal them and move the task forward.</p>}
      </section>}

      {task.status === "assignment" && <section className="sw-project-assignment-panel">
        <div><h4>Team estimates</h4><p>All members submitted. Votes are now visible to the team.</p></div>
        <ul className="sw-project-revealed-votes">{taskEstimates.map(estimate => <li key={estimate.user_id}><span>{members.find(member => member.user_id === estimate.user_id)?.nickname ?? "Member"}</span><strong>{estimate.estimate}</strong></li>)}</ul>
        {lead ? <div className="sw-project-assign-flow">
          <label>Agreed effort<select value={assignmentChoices[task.id]?.estimate ?? ""} onChange={event => setAssignmentChoices(current => ({ ...current, [task.id]: { userId: current[task.id]?.userId ?? "", estimate: event.target.value } }))}><option value="">Choose final effort…</option>{ESTIMATES.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
          <label>Assign this task to<select value={assignmentChoices[task.id]?.userId ?? ""} onChange={event => setAssignmentChoices(current => ({ ...current, [task.id]: { estimate: current[task.id]?.estimate ?? "", userId: event.target.value } }))}><option value="">Choose a team member…</option>{members.map(member => <option key={member.user_id} value={member.user_id}>{member.nickname}</option>)}</select></label>
          <button type="button" className="sw-project-primary" disabled={busy || !assignmentChoices[task.id]?.estimate || !assignmentChoices[task.id]?.userId} onClick={() => void act("assign_project_task", { p_task_id: task.id, p_user_id: assignmentChoices[task.id].userId, p_final_estimate: assignmentChoices[task.id].estimate }, "Task assigned; work tracking has started.")}>Assign &amp; start work</button>
        </div> : <p className="sw-project-waiting-owner">The Project Owner is reviewing the estimates and assigning the work.</p>}
      </section>}

      {task.status === "in_progress" && <section className="sw-project-progress"><div><strong>{task.assignee_id === userId ? "You own this task" : `Assigned to ${assignee?.nickname ?? "a team member"}`}</strong><span>{task.work_started_at ? `Work tracking started ${new Date(task.work_started_at).toLocaleString()}` : "Work tracking is active"}</span>{task.assignee_id === userId && <span>When finished, send it to the Project Owner for review. They will mark it complete after approval.</span>}</div>
        {task.assignee_id === userId && <button type="button" className="sw-project-primary" disabled={busy} onClick={() => void act("update_project_task_status", { p_task_id: task.id, p_status: "review" }, "Sent to the Project Owner for review.")}>Mark finished &amp; submit for review</button>}
      </section>}

      {task.status === "review" && <section className="sw-project-progress"><div><strong>Waiting for Project Owner review</strong>{task.review_submitted_at && <span>Submitted {new Date(task.review_submitted_at).toLocaleString()}</span>}</div>
        {lead && <div className="sw-project-review-actions"><button type="button" className="sw-project-primary" disabled={busy} onClick={() => void act("update_project_task_status", { p_task_id: task.id, p_status: "done" }, "Task approved and completed.")}>Approve &amp; mark complete</button><button type="button" className="sw-project-secondary" disabled={busy} onClick={() => void act("update_project_task_status", { p_task_id: task.id, p_status: "in_progress" }, "Task returned to the assignee.")}>Return for changes</button></div>}
      </section>}

      {task.status === "done" && <section className="sw-project-progress"><div><strong>Approved and complete</strong>{task.completed_at && <span>Completed {new Date(task.completed_at).toLocaleString()}</span>}</div></section>}

      {lead && task.estimates_revealed && task.status !== "assignment" && task.status !== "done" && <div className="sw-project-adjust-estimate"><label>Adjust agreed effort<select value={estimateEdits[task.id] ?? task.final_estimate ?? ""} onChange={event => setEstimateEdits(current => ({ ...current, [task.id]: event.target.value }))}>{ESTIMATES.map(value => <option key={value} value={value}>{value}</option>)}</select></label><button type="button" className="sw-project-text-button" disabled={busy || !estimateEdits[task.id] || estimateEdits[task.id] === task.final_estimate} onClick={() => void act("adjust_project_task_estimate", { p_task_id: task.id, p_final_estimate: estimateEdits[task.id] }, "Agreed effort updated by the Project Owner.")}>Save effort</button></div>}
    </article>;
  };

  if (loading) return <main className="sw-project-screen"><section className="sw-project-board"><p className="sw-project-state">✦ {t("projectsLoading")}</p></section></main>;
  if (error && !projectId && projects.length === 0) return <main className="sw-project-screen"><section className="sw-project-board"><button className="sw-project-back" onClick={() => navigate("/home")}><ArrowLeft size={17}/> {t("backHome")}</button><p className="sw-project-error" role="alert">{error}</p></section></main>;

  if (!projectId) return <main className="sw-project-screen"><section className="sw-project-board">
    <AppBreadcrumb items={[{ label: t("crumbHome"), to: "/home" }, { label: t("crumbProjects") }]} />
    <header className="sw-project-header"><button className="sw-project-back" onClick={() => navigate("/home")}><ArrowLeft size={17}/> {t("backHome")}</button>
      <div><span className="sw-project-eyebrow">✦ {t("projectsEyebrow")} ✦</span><h1>{t("projectsTitle")}</h1><p>{t("projectsIntro")}</p></div>
      <button className="sw-project-primary" onClick={() => { setError(""); setShowCreate(true); }}><Plus size={18}/> {t("projectsNew")}</button></header>
    {error && <p className="sw-project-error" role="alert">{error}</p>}
    {showCreate && <form className="sw-project-create" onSubmit={createProject}>
      <div className="sw-project-form-title"><h2>Create a project room</h2><button type="button" aria-label="Close" onClick={() => setShowCreate(false)}><X size={18}/></button></div>
      <label>Project name<input value={projectName} maxLength={80} minLength={2} onChange={e => setProjectName(e.target.value)} placeholder="For example, HCI Course Project" required/></label>
      <label>Project brief<textarea value={brief} maxLength={2000} onChange={e => setBrief(e.target.value)} placeholder="What is your team building or submitting?" rows={3}/></label>
      <label>Deadline <span className="sw-project-optional">(optional)</span><input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)}/></label>
      <button className="sw-project-primary" disabled={busy}>{busy ? "Creating…" : "Create Project Room"}</button>
    </form>}
    {projects.length === 0 ? <div className="sw-project-empty"><ClipboardList size={42}/><h2>Start with one shared plan</h2><p>Add your assignment, invite teammates, then turn the work into manageable cards.</p>{!showCreate && <button className="sw-project-primary" onClick={() => setShowCreate(true)}><Plus size={18}/> Create project</button>}</div> :
      <div className="sw-project-grid">{projects.map(item => <article className="sw-project-card-wrap" key={item.id}>
        <button className="sw-project-card" onClick={() => navigate(`/projects/${item.id}`)}>
          <span className="sw-project-card-icon"><ClipboardList size={28}/></span><strong>{item.name}</strong><span>{item.brief || "Team assignment"}</span><small>{item.due_date ? `Due ${new Date(`${item.due_date}T00:00:00`).toLocaleDateString()}` : "No deadline set"}</small><b>Open project →</b>
        </button>
        {item.created_by === userId && <button type="button" className="sw-project-delete" aria-label={`Delete ${item.name}`} title={`Delete ${item.name}`} disabled={busy} onClick={() => { setProjectToDelete(item); setDeleteConfirmName(""); }}><Trash2 size={17}/><span>Delete</span></button>}
      </article>)}</div>}
    {projectToDelete && (
      <div className="sw-project-delete-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) { setProjectToDelete(null); setDeleteConfirmName(""); } }}>
        <ModalFocusRoot
          active
          className="sw-project-delete-dialog"
          role="alertdialog"
          aria-labelledby="sw-project-delete-title"
          aria-describedby="sw-project-delete-desc"
          onEscape={() => { setProjectToDelete(null); setDeleteConfirmName(""); }}
        >
          <h2 id="sw-project-delete-title">{t("deleteProjectTitle")}</h2>
          <p id="sw-project-delete-desc">{t("deleteProjectBody")}</p>
          <label>{t("typeToConfirm")}: “{projectToDelete.name}”
            <input value={deleteConfirmName} onChange={(e) => setDeleteConfirmName(e.target.value)} autoComplete="off" />
          </label>
          <div className="sw-project-delete-actions">
            <button type="button" className="sw-project-secondary" onClick={() => { setProjectToDelete(null); setDeleteConfirmName(""); }}>{t("cancel")}</button>
            <button type="button" className="sw-project-delete" disabled={busy || deleteConfirmName.trim() !== projectToDelete.name} onClick={() => void deleteProjectConfirmed()}>
              {busy ? t("loading") : t("deleteProjectConfirm")}
            </button>
          </div>
        </ModalFocusRoot>
      </div>
    )}
  </section></main>;

  if (!project) return <main className="sw-project-screen"><section className="sw-project-board"><button className="sw-project-back" onClick={() => navigate("/projects")}><ArrowLeft size={17}/> All Projects</button><p className="sw-project-error" role="alert">{error || "Project not found or you do not have access."}</p></section></main>;

  const friendChoices = friends.filter(friend => !members.some(m => m.user_id === friend.other_user_id));
  return <main className="sw-project-screen"><section className="sw-project-board sw-project-detail">
    <AppBreadcrumb items={[{ label: t("crumbHome"), to: "/home" }, { label: t("crumbProjects"), to: "/projects" }, { label: project.name }]} />
    <header className="sw-project-detail-header"><button className="sw-project-back" onClick={() => navigate("/projects")}><ArrowLeft size={17}/> {t("crumbProjects")}</button><div><span className="sw-project-eyebrow">✦ {lead ? "PROJECT OWNER" : "TEAM PROJECT"} ✦</span><h1>{project.name}</h1><p>{project.brief || "Plan the work together, then keep each task moving."}</p></div>
      <div className="sw-project-deadline">{project.due_date ? <>Deadline<strong>{new Date(`${project.due_date}T00:00:00`).toLocaleDateString()}</strong></> : "No deadline"}</div></header>
    {error && <p className="sw-project-error" role="alert">{error}</p>}{notice && <p className="sw-project-notice" role="status">{notice}</p>}
    <div className="sw-project-members"><div><h2>Team</h2><p>{members.length} {members.length === 1 ? "member" : "members"}</p></div>
      <div className="sw-project-member-list">{members.map(member => <span className="sw-project-member" key={member.user_id}><img src={`/assets/avatars/portrait-${member.avatar_id}.png`} alt=""/><strong>{member.user_id === userId ? `${member.nickname} (you)` : member.nickname}</strong>{member.role === "lead" && <small>Owner</small>}</span>)}</div>
      {lead && !inviteOpen && (
        <button
          type="button"
          className="sw-project-secondary"
          onClick={() => { setInviteOpen(true); setError(""); }}
        >
          <UserPlus size={16} aria-hidden="true" />
          Invite friends
        </button>
      )}
      {lead && inviteOpen && (
        friendChoices.length > 0 ? (
          <div className="sw-project-invite">
            <label className="sw-project-invite-label">
              <span>Invite a friend</span>
              <select
                aria-label="Choose a friend to invite"
                value={inviteFriendId}
                onChange={(event) => {
                  setInviteFriendId(event.target.value);
                  setError("");
                }}
              >
                <option value="">Choose a friend…</option>
                {friendChoices.map((friend) => (
                  <option key={friend.other_user_id} value={friend.other_user_id}>
                    {friend.nickname}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="sw-project-primary sw-project-invite-btn"
              disabled={inviteBusy || !inviteFriendId}
              onClick={() => void sendProjectInvite()}
            >
              <UserPlus size={16} aria-hidden="true" />
              {inviteBusy ? "Sending…" : "Invite"}
            </button>
            <button
              type="button"
              className="sw-project-secondary"
              onClick={() => { setInviteOpen(false); setInviteFriendId(""); }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="sw-project-invite-empty" role="status">
            <p>No friends left to invite. Add friends from Home, then come back here.</p>
            <button
              type="button"
              className="sw-project-secondary"
              onClick={() => navigate("/home?panel=friends")}
            >
              <UserPlus size={16} aria-hidden="true" />
              Find friends
            </button>
            <button
              type="button"
              className="sw-project-text-button"
              onClick={() => setInviteOpen(false)}
            >
              Close
            </button>
          </div>
        )
      )}
    </div>
    <section className="sw-project-work"><div className="sw-project-section-heading"><div><span className="sw-project-eyebrow">✦ SHARED PLAN ✦</span><h2>Work cards</h2></div><span>{tasks.length} {tasks.length === 1 ? "task" : "tasks"}</span></div>
      <p className="sw-project-flow-note">Each task moves in order: everyone estimates → owner reviews votes and assigns one member → assignee works → owner reviews.</p>
      {lead && <form className="sw-project-task-form" onSubmit={createTask}><label>Task title<input value={taskTitle} onChange={e => setTaskTitle(e.target.value)} minLength={2} maxLength={120} placeholder="What needs to be done?" required/></label><label>Done means…<input value={definition} onChange={e => setDefinition(e.target.value)} minLength={3} maxLength={1000} placeholder="What result must the assignee deliver?" required/></label><button type="submit" className="sw-project-primary" disabled={busy || taskSaving || !taskWorkflowReady}><Plus size={17}/>{taskSaving ? "Adding task…" : "Add task"}</button></form>}
      {!lead && tasks.length === 0 && <p className="sw-project-member-note">The Project Owner will add the first task here.</p>}
      {tasks.length === 0 ? <div className="sw-project-no-tasks"><ClipboardList size={28}/><strong>No work cards yet</strong><span>Add the first task from your assignment.</span></div> : <div className="sw-project-lanes">{TASK_LANES.map(lane => {
        const laneTasks = tasks.filter(task => lane.statuses.includes(task.status));
        return <section className="sw-project-lane" key={lane.id} aria-labelledby={`lane-${lane.id}`}>
          <header><div><h3 id={`lane-${lane.id}`}>{lane.title}</h3><p>{lane.description}</p></div><span>{laneTasks.length}</span></header>
          {laneTasks.length ? <div className="sw-project-lane-cards">{laneTasks.map(renderTaskCard)}</div> : <p className="sw-project-lane-empty">No tasks at this step yet.</p>}
        </section>;
      })}</div>}
    </section>
  </section></main>;
}
