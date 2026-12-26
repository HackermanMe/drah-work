// Une partie de l'écran qui plante n'emporte pas la page : le reste continue, et on peut la relancer.
import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { PixelObject, toast } from "./shared";
import { tr } from "@/lib/i18n";

// close : une fenêtre ou l'étage se referme, plutôt que d'afficher l'erreur à sa place.
export class Guard extends Component<{ children: ReactNode; close?: () => void }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  tries = 0;
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch() {
    if (!this.props.close || ++this.tries > 3) return;
    this.props.close();
    toast(tr("Part of the screen ran into a problem and closed."), "error");
    this.setState({ error: null });
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.close) return null;
    return (
      <div role="alert" className="m-auto flex max-w-sm flex-col items-center p-6 text-center">
        <PixelObject name="chat2" scale={5} className="mb-4" /><h2 className="text-[18px] font-semibold">{tr("This view can't be displayed anymore")}</h2>
        <p className="mt-1.5 text-pretty text-muted-foreground">{tr("Your agents keep working. If Drah Work was just updated, reload the page.")}</p>
        <div className="mt-4 flex gap-2"><Button onClick={() => location.reload()}>{tr("Reload the page")}</Button><Button variant="outline" onClick={() => this.setState({ error: null })}>{tr("Try again")}</Button></div>
        <p className="mt-4 font-mono text-[12px] break-words text-muted-foreground">{error.message.slice(0, 200)}</p>
      </div>
    );
  }
}
