// Une partie de l'écran qui plante n'emporte pas la page : le reste continue, et on peut la relancer.
import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { PixelObject, toast } from "./shared";

// close : une fenêtre ou l'étage se referme, plutôt que d'afficher l'erreur à sa place.
export class Guard extends Component<{ children: ReactNode; close?: () => void }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  tries = 0;
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch() {
    if (!this.props.close || ++this.tries > 3) return;
    this.props.close();
    toast("Une partie de l'écran a eu un problème, elle s'est refermée.", "error");
    this.setState({ error: null });
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.close) return null;
    return (
      <div role="alert" className="m-auto flex max-w-sm flex-col items-center p-6 text-center">
        <PixelObject name="chat2" scale={5} className="mb-4" /><h2 className="text-[18px] font-semibold">Cette vue ne s'affiche plus</h2>
        <p className="mt-1.5 text-pretty text-muted-foreground">Tes agents continuent de travailler. Si Agent Bridge vient d'être mis à jour, recharge la page.</p>
        <div className="mt-4 flex gap-2"><Button onClick={() => location.reload()}>Recharger la page</Button><Button variant="outline" onClick={() => this.setState({ error: null })}>Réessayer</Button></div>
        <p className="mt-4 font-mono text-[12px] break-words text-muted-foreground">{error.message.slice(0, 200)}</p>
      </div>
    );
  }
}
