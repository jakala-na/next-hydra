<?php

use Drupal\language\Entity\ConfigurableLanguage;

$source = dirname(__DIR__) . '/.site-locales.json';
$settings = json_decode(file_get_contents($source), TRUE, 512, JSON_THROW_ON_ERROR);
$factory = \Drupal::configFactory();
$site = $factory->getEditable('system.site');
$negotiation = $factory->getEditable('language.negotiation');
$prefixes = $negotiation->get('url.prefixes') ?? [];
$previousDefault = $site->get('default_langcode');
$default = $settings['defaultLangcode'];
if ($previousDefault && $previousDefault !== $default && ($prefixes[$previousDefault] ?? '') === '') {
  $prefixes[$previousDefault] = $previousDefault;
}
foreach ($settings['locales'] as $locale) {
  if (!ConfigurableLanguage::load($locale['code'])) {
    ConfigurableLanguage::createFromLangcode($locale['code'])
      ->setName($locale['name'])
      ->save();
  }
  $prefixes[$locale['code']] = $locale['prefix'];
}
$site->set('default_langcode', $default)->save();
$negotiation->set('url.prefixes', $prefixes)->save();
