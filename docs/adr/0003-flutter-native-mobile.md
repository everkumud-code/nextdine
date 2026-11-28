# ADR 0003: Flutter Native Mobile

Status: Accepted

## Context
Customer and rider apps need Android/iOS support without maintaining two independent mobile codebases.

## Decision
Use Flutter for customer and rider native apps. Admin, POS and KDS remain responsive web apps initially.

## Consequences
Shared mobile client stack; test platform plugins on both OSes. Background location follows OS policies and explicit consent.
