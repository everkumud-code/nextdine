# ADR 0001: Modular Monolith

Status: Accepted

## Context
Many business domains must reach a reliable pilot without premature microservice deployment and consistency complexity.

## Decision
Start with NestJS modular monolith, explicit bounded contexts and background workers. Modules use application/domain interfaces rather than direct cross-module table access. Extract a service only with a documented operational/scaling reason.

## Consequences
Simpler deployment and transactions; module boundaries and outbox patterns must be enforced.
