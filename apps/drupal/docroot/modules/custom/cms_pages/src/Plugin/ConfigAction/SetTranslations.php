<?php

declare(strict_types=1);

namespace Drupal\cms_pages\Plugin\ConfigAction;

use Drupal\Core\Config\Action\Attribute\ConfigAction;
use Drupal\Core\Config\Action\ConfigActionException;
use Drupal\Core\Config\Action\ConfigActionPluginInterface;
use Drupal\Core\Plugin\ContainerFactoryPluginInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\language\ConfigurableLanguageManagerInterface;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Translates configuration in a recipe, which has no other way to do so.
 *
 * The value has the translated properties of each language:
 * @code
 * canvas.page_variant.example:
 *   setTranslations:
 *     de:
 *       component_tree.[uuid].inputs.heading: Kontakt
 * @endcode
 */
#[ConfigAction(
  id: 'setTranslations',
  admin_label: new TranslatableMarkup('Set translations'),
)]
final class SetTranslations implements ConfigActionPluginInterface, ContainerFactoryPluginInterface {

  public function __construct(
    private readonly ConfigurableLanguageManagerInterface $languageManager,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container, array $configuration, $plugin_id, $plugin_definition): static {
    return new static($container->get('language_manager'));
  }

  /**
   * {@inheritdoc}
   */
  public function apply(string $configName, mixed $value): void {
    if (!\is_array($value)) {
      throw new ConfigActionException("The translations of $configName are not grouped by language.");
    }
    foreach ($value as $langcode => $properties) {
      if ($this->languageManager->getLanguage($langcode) === NULL) {
        throw new ConfigActionException("$configName cannot be translated: the site has no language $langcode.");
      }
      $translation = $this->languageManager->getLanguageConfigOverride($langcode, $configName);
      foreach ($properties as $property => $translated) {
        $translation->set($property, $translated);
      }
      $translation->save();
    }
  }

}
