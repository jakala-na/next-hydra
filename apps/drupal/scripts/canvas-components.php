<?php

/**
 * @file
 * Refreshes the Canvas Library after importing the site's code components.
 *
 * Run with `drush php:script scripts/canvas-components`.
 */

declare(strict_types=1);

use Drupal\canvas\Plugin\Canvas\ComponentSource\JsComponent;

// The starter has one frontend. Read editable config so a runtime URL
// override is never saved and other frontend settings remain intact.
$settings = \Drupal::configFactory()->getEditable('canvas_headless.settings');
if (!$settings->get('frontends.0.url')) {
  throw new RuntimeException('Configure the website in Canvas under Headless frontends.');
}

// Canvas keeps a separate enable switch for the Library entry.
$names = \Drupal::entityQuery('js_component')
  ->accessCheck(FALSE)
  ->condition('type', 'external')
  ->condition('status', TRUE)
  ->execute();
if (!$names) {
  throw new RuntimeException('No external Canvas components found. Leaving the Library unchanged.');
}
$ids = array_map(JsComponent::componentIdFromJavascriptComponentId(...), $names);
$enabled = \Drupal::entityQuery('component')
  ->accessCheck(FALSE)
  ->condition('id', array_values($ids), 'IN')
  ->condition('status', TRUE)
  ->execute();
if (!$enabled) {
  throw new RuntimeException('No enabled external Canvas components found. Leaving the Library unchanged.');
}
sort($enabled, SORT_STRING);

if ($settings->get('frontends.0.components') !== $enabled) {
  $settings->set('frontends.0.components', $enabled)->save();
}
printf("Canvas Library: %d components for the primary frontend.\n", count($enabled));
